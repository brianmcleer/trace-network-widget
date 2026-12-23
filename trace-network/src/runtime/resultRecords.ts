/**
 * Trace results as data (off unless turned on in settings).
 *
 * With the setting on, the widget publishes the last trace as two Experience Builder
 * output data sources: the pipes it found (lines) and the valves it found (points).
 * A Table, List or Chart in the app can then show them, and data actions (export,
 * zoom, a mailing list for the pipes that lose water) work on them like any layer.
 *
 * This file decides what each record holds. Pure logic: no Experience Builder or
 * Maps SDK code, so it is unit tested (tests/resultRecords.test.cjs). The widget
 * does the framework calls.
 */

export type ResultKind = 'line' | 'point'
export const RESULT_KINDS: ResultKind[] = ['line', 'point']

/** Off for any value but true, so apps saved before the setting existed are unchanged. */
export function resultsAsDataEnabled (config: any): boolean {
  return !!config && config.publishResultsAsData === true
}

/** Id of the output data source for one kind. The settings panel creates them under these ids. */
export function outputDataSourceId (widgetId: string, kind: ResultKind): string {
  return `${widgetId}-trace-${kind === 'line' ? 'pipes' : 'valves'}`
}

/** REST geometry type name for a kind, as the data source json wants it. */
export function esriGeometryType (kind: ResultKind): 'esriGeometryPolyline' | 'esriGeometryPoint' {
  return kind === 'line' ? 'esriGeometryPolyline' : 'esriGeometryPoint'
}

/** Geometry type name the Maps SDK uses for a kind. */
export function sdkGeometryType (kind: ResultKind): 'polyline' | 'point' {
  return kind === 'line' ? 'polyline' : 'point'
}

/** Field names of every result record, in display order. */
export const FIELD_OBJECTID = 'OBJECTID'
export const FIELD_NAME = 'AssetName'
export const FIELD_RESULT = 'Result'
export const FIELD_TRACE = 'TraceType'
export const FIELD_CODE = 'ResultCode'
export const RECORD_FIELDS = [FIELD_OBJECTID, FIELD_NAME, FIELD_RESULT, FIELD_TRACE, FIELD_CODE]

/** One feature a trace found: its shape, its name and what the trace says about it. */
export interface ResultItem { feat: { id?: string, label?: string, geometry?: any }, role: string }
/** One trace's result, as the widget keeps it. Only these three members are read here. */
export interface ResultSet { kind: string, lineFeats: ResultItem[], pointFeats: ResultItem[] }

/** Words shown in the Result and TraceType columns, in the app's language. */
export interface ResultNames {
  /** By role: dry, connected, close, valve. */
  role: { [role: string]: string }
  /** By trace kind: isolation, connected, connectedValves. */
  kind: { [kind: string]: string }
}

export interface ResultRow { geometry: any, attributes: { [field: string]: any } }

const clip = (v: any, max: number): string => {
  const s = v === null || v === undefined ? '' : String(v)
  return s.length > max ? s.slice(0, max) : s
}

/**
 * Turn the trace results into the rows of the two data sources. Features with no
 * shape are left out. Object ids count from 1 within each kind. A pipe found by two
 * trace types is listed once per trace type, so a table can be filtered by TraceType.
 */
export function buildResultRows (results: ResultSet[], names: ResultNames): { [K in ResultKind]: ResultRow[] } {
  const out: { [K in ResultKind]: ResultRow[] } = { line: [], point: [] }
  const add = (kind: ResultKind, traceKind: string, item: ResultItem): void => {
    const geometry = item?.feat?.geometry
    if (!geometry) return
    const role = clip(item.role, 50)
    out[kind].push({
      geometry,
      attributes: {
        [FIELD_OBJECTID]: out[kind].length + 1,
        [FIELD_NAME]: clip(item.feat.label, 255),
        [FIELD_RESULT]: clip(names?.role?.[role] ?? role, 100),
        [FIELD_TRACE]: clip(names?.kind?.[traceKind] ?? traceKind, 100),
        [FIELD_CODE]: role
      }
    })
  }
  for (const r of results || []) {
    for (const item of r?.lineFeats || []) add('line', r.kind, item)
    for (const item of r?.pointFeats || []) add('point', r.kind, item)
  }
  return out
}
