// VERSION: 1.1.1 Esri check: label field order, cancel detection - 2026-12-04
//
// Everything in this file is plain TypeScript with no imports, so the settings panel can
// use it (no Maps SDK there) and the tests can run it with node --test.
//
// The widget talks to the trace network through the service's own REST endpoint:
//   <service>/TraceNetworkServer/trace
// Experience Builder has no built-in trace tool for trace networks (the Utility Network
// Trace widget only reads utility networks), so the request is built here.

/** One place to start a trace. Lines need edge: true so the server gets percentAlong. */
export interface TraceStart {
  globalId: string
  edge?: boolean
}

/** Runs one Connected trace and returns the ids of everything the trace reached. */
export type RunTrace = (starts: TraceStart[], barriers: string[]) => Promise<Set<string>>

export interface ShutoffPlan {
  /** true: a source reaches the picked line. false: none does. null: no source layer set. */
  fed: boolean | null
  /** Valves to close, the ones that still have water on the far side. */
  close: string[]
  /** Valves on the edge of the section that are already cut off once the others close. */
  notNeeded: string[]
  /** Everything that loses water (lines and points), not counting the closed valves. */
  dry: Set<string>
  /** No valve sits between the picked line and the source. */
  noValves: boolean
  /** A source sits inside the section, so closing valves alone will not drain it. */
  sourceInside: boolean
}

export interface ConnectedPlan {
  /** Everything the trace reached, valves included. */
  reached: Set<string>
  /** The valves among them. */
  valves: string[]
}

/** Global ids compare without braces and in upper case. */
export function normId (id: any): string {
  return String(id == null ? '' : id).replace(/[{}]/g, '').trim().toUpperCase()
}

/** The form the REST endpoint wants: {UPPER-CASE-GUID}. */
export function toGuid (id: any): string {
  return `{${normId(id)}}`
}

/** Strips a trailing slash, a layer number and any query string from a service address. */
export function cleanServiceUrl (url: string): string {
  let u = String(url || '').trim().split('?')[0].replace(/\/+$/, '')
  u = u.replace(/\/(FeatureServer|MapServer)\/\d+$/i, '/$1')
  return u
}

export function isServiceUrl (url: string): boolean {
  return /^https?:\/\/.+\/(FeatureServer|MapServer)$/i.test(cleanServiceUrl(url))
}

/** <service>/FeatureServer  ->  <service>/TraceNetworkServer/trace */
export function traceUrl (serviceUrl: string): string {
  return cleanServiceUrl(serviceUrl).replace(/\/(FeatureServer|MapServer)$/i, '/TraceNetworkServer/trace')
}

export function layerUrl (serviceUrl: string, layerId: number): string {
  return `${cleanServiceUrl(serviceUrl)}/${layerId}`
}

/** The form fields for one Connected trace. */
export function buildTraceParams (starts: TraceStart[], barriers: string[], gdbVersion: string): { [key: string]: string } {
  const locations: any[] = []
  for (const s of starts) {
    const loc: any = { traceLocationType: 'startingPoint', globalId: toGuid(s.globalId) }
    if (s.edge) loc.percentAlong = 0.5
    locations.push(loc)
  }
  for (const b of barriers) locations.push({ traceLocationType: 'barrier', globalId: toGuid(b) })
  const params: { [key: string]: string } = {
    f: 'json',
    traceType: 'connected',
    traceLocations: JSON.stringify(locations),
    // validateConsistency false: the trace still runs when the network has areas waiting
    // for validation. The widget warns about those areas separately.
    traceConfiguration: JSON.stringify({ includeBarriers: true, validateConsistency: false, ignoreBarriersAtStartingPoints: true }),
    resultTypes: JSON.stringify([{ type: 'elements', includeGeometry: false }])
  }
  if (gdbVersion && gdbVersion.trim()) params.gdbVersion = gdbVersion.trim()
  return params
}

/**
 * Reads the ids out of a trace response. Throws with the server's words when it failed, or
 * with noResultMessage (translated by the caller) when the server gave no words.
 */
export function parseTraceElements (json: any, noResultMessage = ''): Set<string> {
  if (!json || json.error || json.success === false || !json.traceResults) {
    const e = json && json.error
    const detail = e && Array.isArray(e.details) && e.details.length ? ` ${e.details.join(' ')}` : ''
    throw new Error(e && e.message ? `${e.message}${detail}` : noResultMessage)
  }
  const out = new Set<string>()
  const elements: any[] = json.traceResults.elements || []
  for (const el of elements) {
    if (el && el.globalId) out.add(normId(el.globalId))
  }
  return out
}

/** The trace types the widget offers, named the way the panel shows them. */
export type TraceKind = 'isolation' | 'connected' | 'connectedValves'

/**
 * Which valves to close to take the picked spots out of service.
 *
 * A pressurized system has no fixed flow direction, so this does not trace upstream.
 * It runs up to three Connected traces instead:
 *   1. from the starting points, every valve and every user barrier a barrier: the section
 *      and the valves around it
 *   2. from the sources, user barriers only: everything that has water today
 *   3. from the sources, the section's valves and the user barriers as barriers: everything
 *      that still has water
 * A valve around the section only needs closing when trace 3 still reaches it.
 */
export async function planShutoff (run: RunTrace, starts: TraceStart[], valveIds: string[], sourceIds: string[], userBarriers: string[] = []): Promise<ShutoffPlan> {
  const startIds = starts.map((s: TraceStart) => normId(s.globalId))
  const startSet = new Set(startIds)
  const valves = valveIds.map(normId)
  const sources = sourceIds.map(normId)
  const extra = userBarriers.map(normId)
  const valveSet = new Set(valves)
  // A valve picked as a starting point is part of the section, not a wall around it.
  const walls = Array.from(new Set([...valves.filter((v: string) => !startSet.has(v)), ...extra]))
  const norm = starts.map((s: TraceStart) => ({ globalId: normId(s.globalId), edge: !!s.edge }))

  const section = await run(norm, walls)
  const boundary: string[] = []
  const zone = new Set<string>()
  section.forEach((id: string) => {
    if (valveSet.has(id) && !startSet.has(id)) boundary.push(id)
    else if (extra.indexOf(id) === -1) zone.add(id)
  })
  startIds.forEach((id: string) => zone.add(id))

  const sourceInside = sources.some((s: string) => zone.has(s))
  if (sources.length === 0) {
    return { fed: null, close: boundary, notNeeded: [], dry: zone, noValves: boundary.length === 0, sourceInside: false }
  }
  if (sourceInside) {
    return { fed: true, close: boundary, notNeeded: [], dry: zone, noValves: boundary.length === 0, sourceInside: true }
  }

  const fromSources = sources.map((s: string) => ({ globalId: s }))
  const supplied = await run(fromSources, extra)
  if (!startIds.some((id: string) => supplied.has(id))) {
    return { fed: false, close: boundary, notNeeded: [], dry: zone, noValves: boundary.length === 0, sourceInside: false }
  }
  if (boundary.length === 0) {
    return { fed: true, close: [], notNeeded: [], dry: new Set<string>(zone), noValves: true, sourceInside: false }
  }

  const stillWet = await run(fromSources, Array.from(new Set([...boundary, ...extra])))
  const close = boundary.filter((v: string) => stillWet.has(v))
  const notNeeded = boundary.filter((v: string) => !stillWet.has(v))
  const closeSet = new Set(close)
  const dry = new Set<string>(zone)
  supplied.forEach((id: string) => { if (!stillWet.has(id) && !closeSet.has(id) && extra.indexOf(id) === -1) dry.add(id) })
  return { fed: true, close, notNeeded, dry, noValves: false, sourceInside: false }
}

/** Everything connected to the starting points, optionally stopping at valves. */
export async function planConnected (run: RunTrace, starts: TraceStart[], valveIds: string[], stopAtValves: boolean, userBarriers: string[] = []): Promise<ConnectedPlan> {
  const startIds = starts.map((s: TraceStart) => normId(s.globalId))
  const startSet = new Set(startIds)
  const valves = valveIds.map(normId)
  const valveSet = new Set(valves)
  const extra = userBarriers.map(normId)
  const walls = Array.from(new Set([...(stopAtValves ? valves.filter((v: string) => !startSet.has(v)) : []), ...extra]))
  const reached = await run(starts.map((s: TraceStart) => ({ globalId: normId(s.globalId), edge: !!s.edge })), walls)
  startIds.forEach((id: string) => reached.add(id))
  const found: string[] = []
  reached.forEach((id: string) => { if (valveSet.has(id)) found.push(id) })
  return { reached, valves: found }
}

export interface PointShape {
  id: string
  x: number
  y: number
}

/** The id of the point closest to (x, y), or null when none is within maxDistance. */
export function nearestPoint (x: number, y: number, points: PointShape[], maxDistance: number): string | null {
  let best: string | null = null
  let bestDist = maxDistance
  for (const p of points) {
    const d = Math.sqrt((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y))
    if (d <= bestDist) { bestDist = d; best = p.id }
  }
  return best
}

export interface LineShape {
  id: string
  paths: number[][][]
}

function segmentDistance (px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const cx = ax + t * dx
  const cy = ay + t * dy
  return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy))
}

/** The id of the line closest to a point, or null when none is within maxDistance. */
export function nearestLine (x: number, y: number, lines: LineShape[], maxDistance: number): string | null {
  let best: string | null = null
  let bestDist = maxDistance
  for (const line of lines) {
    for (const path of line.paths || []) {
      for (let i = 0; i + 1 < path.length; i++) {
        const d = segmentDistance(x, y, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1])
        if (d <= bestDist) { bestDist = d; best = line.id }
      }
    }
  }
  return best
}

/**
 * What a click picks, the way the Utility Network Trace widget does it: a point feature
 * (valve, pump, fitting) wins when the click is on one, otherwise the nearest line.
 */
export function pickFeature (x: number, y: number, points: PointShape[], lines: LineShape[], maxDistance: number): { id: string, edge: boolean } | null {
  const p = nearestPoint(x, y, points, maxDistance * 0.8)
  if (p) return { id: p, edge: false }
  const l = nearestLine(x, y, lines, maxDistance)
  return l ? { id: l, edge: true } : null
}

export interface ServiceLayerInfo {
  id: number
  name: string
  geometryType?: string
  type?: string
}

export interface LayerGuess {
  lineLayerId: number | null
  valveLayerId: number | null
  sourceLayerId: number | null
  otherLayerIds: number[]
}

/** A first guess at which layer is which, from the layer names in the service. */
export function guessLayers (layers: ServiceLayerInfo[]): LayerGuess {
  const usable = (layers || []).filter((l: ServiceLayerInfo) => {
    const n = String(l.name || '')
    if (/error|dirty|system junction|trace network/i.test(n)) return false
    if (l.type && !/feature layer/i.test(l.type)) return false
    return /point|polyline/i.test(String(l.geometryType || ''))
  })
  const isLine = (l: ServiceLayerInfo): boolean => /polyline/i.test(String(l.geometryType))
  const lines = usable.filter(isLine)
  const points = usable.filter((l: ServiceLayerInfo) => !isLine(l))
  const line = lines.find((l: ServiceLayerInfo) => /pipe|main|line/i.test(l.name)) || lines[0]
  const valve = points.find((l: ServiceLayerInfo) => /valve/i.test(l.name))
  const source = points.find((l: ServiceLayerInfo) => /pump|source|tank|well|plant|reservoir/i.test(l.name))
  const taken = [valve, source].filter(Boolean).map((l: any) => l.id)
  return {
    lineLayerId: line ? line.id : null,
    valveLayerId: valve ? valve.id : null,
    sourceLayerId: source ? source.id : null,
    otherLayerIds: points.filter((l: ServiceLayerInfo) => taken.indexOf(l.id) === -1).map((l: ServiceLayerInfo) => l.id)
  }
}

/** "2, 5" -> [2, 5]. Anything that is not a whole number is dropped. */
export function parseIdList (text: any): number[] {
  if (Array.isArray(text)) return text.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0)
  return String(text == null ? '' : text).split(/[,\s]+/).filter((s: string) => /^\d+$/.test(s)).map(Number)
}

/**
 * true when the error is a cancelled request (AbortController, esri/request or goTo). A
 * cancelled request is not a failed one: the widget shows nothing for it.
 */
export function isAbortError (e: any): boolean {
  if (!e) return false
  const name = String(e.name || '')
  return name === 'AbortError' || /^(request:)?abort/i.test(name) || e.code === 20
}

/** The field names a label template or expression reads: {assetid}, $feature.assetid, $feature["assetid"], [assetid]. */
export function fieldsInTemplate (text: any): string[] {
  const s = String(text == null ? '' : text)
  const out: string[] = []
  const add = (n: string): void => { if (n && out.indexOf(n) === -1) out.push(n) }
  for (const m of Array.from(s.matchAll(/\{([A-Za-z_][A-Za-z0-9_.]*)\}/g))) add(m[1])
  for (const m of Array.from(s.matchAll(/\$feature\.([A-Za-z_][A-Za-z0-9_]*)/g))) add(m[1])
  for (const m of Array.from(s.matchAll(/\$feature\[\s*["']([^"']+)["']\s*\]/g))) add(m[1])
  for (const m of Array.from(s.matchAll(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g))) add(m[1])
  return out
}

export interface LabelSources {
  /** Field names in the layer. */
  fields: string[]
  /** The field set in the widget settings. */
  configured?: string
  /** The layer's popup title, when the service has one. */
  popupTitle?: any
  /** Label expressions from the layer's labelingInfo. */
  labelExpressions?: any[]
  displayField?: string
  objectIdField: string
}

/**
 * The field that names a feature in lists. The field set in the settings wins; after that
 * Esri's order: popup title field, labeling field, display field, object id. Names are
 * matched without case and returned as the layer spells them.
 */
export function chooseLabelField (src: LabelSources): string {
  const byLower: { [k: string]: string } = {}
  for (const f of src.fields || []) byLower[String(f).toLowerCase()] = f
  const real = (n: any): string => byLower[String(n == null ? '' : n).toLowerCase()] || ''
  const candidates: string[] = [String(src.configured || '')]
  candidates.push(...fieldsInTemplate(src.popupTitle))
  for (const e of src.labelExpressions || []) candidates.push(...fieldsInTemplate(e))
  candidates.push(String(src.displayField || ''))
  for (const c of candidates) {
    const hit = real(c)
    if (hit) return hit
  }
  return src.objectIdField
}
