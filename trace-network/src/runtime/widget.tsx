// VERSION: 1.2.0 Trace results as data (off by default) - 2026-12-23
/**
 * Trace Network widget runtime.
 *
 * Runs traces against an ArcGIS trace network from an Experience Builder app. Experience
 * Builder's Utility Network Trace widget only reads utility networks, so this widget calls the
 * service's TraceNetworkServer/trace endpoint itself.
 *
 * The panel copies the layout of Esri's Utility Network Trace widget so people who know one
 * know the other: an Inputs tab with Trace types, Starting points and Barriers blocks, a Run
 * button, and a Results tab with one block per trace. The parts are Calcite components, the
 * same ones the Esri widget is built from.
 *
 * Trace types:
 *   Valves to close         the valves that shut off the starting points (isolation)
 *   Connected               everything joined to the starting points
 *   Connected up to valves  the same, stopping at the nearest valves
 *
 * The trace logic is in trace.ts (no SDK imports, covered by tests). This file does the map
 * work: reading the layers once, map clicks, drawing flags and results as client-side feature
 * layers, and the panel.
 */
import { React, hooks, type AllWidgetProps, DataSourceManager, DataSourceStatus } from 'jimu-core'
import { JimuMapViewComponent, type JimuMapView, loadArcGISJSAPIModules } from 'jimu-arcgis'
import { Button } from 'jimu-ui'
import { CalciteIcon } from 'calcite-components'
import 'calcite-components'
import { type IMConfig, DEFAULTS } from '../config'
import defaultMessages from './translations/default'
import { useTokens } from './theme'
import HelpPopup from './components/HelpPopup'
import FirstRunHint from './components/FirstRunHint'
import { buildHelpSections, type HelpFeatures } from './helpSections'
import { beacon } from '../shared/beacon'
import type { BeaconHandle } from '../shared/beacon'
import {
  buildTraceParams, parseTraceElements, planShutoff, planConnected, pickFeature,
  traceUrl, layerUrl, cleanServiceUrl, isServiceUrl, normId, parseIdList, isAbortError, chooseLabelField,
  type RunTrace, type TraceStart, type LineShape, type PointShape, type TraceKind
} from './trace'
import { resultsAsDataEnabled, outputDataSourceId, sdkGeometryType, buildResultRows, RESULT_KINDS } from './resultRecords'

const { useState, useEffect, useCallback, useRef, useMemo } = React

type Kind = 'line' | 'valve' | 'source' | 'other'
type Tab = 'inputs' | 'results'
type PickMode = '' | 'start' | 'barrier'

interface Feat {
  id: string
  kind: Kind
  label: string
  geometry: any
}

interface NetworkData {
  byId: { [id: string]: Feat }
  lines: LineShape[]
  points: PointShape[]
  valveIds: string[]
  sourceIds: string[]
}

/** A starting point or barrier: the feature it sits on and where the user clicked. */
interface Flag {
  feat: Feat
  edge: boolean
  x: number
  y: number
}

interface Counts { pipes: number, valves: number, sources: number, other: number }

interface TraceResult {
  kind: TraceKind
  counts: Counts
  /** Valves listed in the block: valves to close, or valves found. */
  valves: Feat[]
  notNeededCount: number
  notes: string[]
  lineFeats: Array<{ feat: Feat, role: string }>
  pointFeats: Array<{ feat: Feat, role: string }>
}

interface Mods {
  FeatureLayer: any
  Graphic: any
  Point: any
  esriRequest: any
}

// Result colors. Fixed on purpose so the help guide can name them.
const COLOR_DRY = [232, 131, 12, 1]
const COLOR_CONNECTED = [26, 152, 80, 1]
const COLOR_CLOSE = [215, 25, 28, 1]
const COLOR_VALVE = [106, 61, 154, 1]
const COLOR_START = [53, 172, 70, 1]
const COLOR_BARRIER = [216, 48, 32, 1]

/** How close a click has to be to a feature, in screen pixels. */
const PICK_PIXELS = 14
const PAGE_SIZE = 1000
const KIND_ORDER: TraceKind[] = ['isolation', 'connected', 'connectedValves']

const errorText = (e: any): string => {
  const m = e && (e.details?.messages?.[0] || e.message)
  return m ? String(m) : ''
}

const rgba = (c: number[]): string => `rgba(${c.join(',')})`

export default function Widget (props: AllWidgetProps<IMConfig>): React.ReactElement {
  const { id, useMapWidgetIds } = props
  const t = hooks.useTranslation(defaultMessages)
  const tokens = useTokens()

  const cfg = useMemo(() => {
    const c: any = props.config || {}
    const pick = (k: string): any => (c[k] === undefined || c[k] === null ? (DEFAULTS as any)[k] : c[k])
    return {
      serviceUrl: cleanServiceUrl(pick('serviceUrl')),
      gdbVersion: String(pick('gdbVersion') || ''),
      lineLayerId: Number(pick('lineLayerId')),
      valveLayerId: Number(pick('valveLayerId')),
      sourceLayerId: Number(pick('sourceLayerId')),
      otherLayerIds: parseIdList(Array.from(pick('otherLayerIds') || [])),
      labelField: String(pick('labelField') || ''),
      enableShutoff: pick('enableShutoff') !== false,
      enableConnected: pick('enableConnected') !== false,
      enableCopy: pick('enableCopy') !== false,
      showHelp: pick('showHelp') !== false,
      resultsAsData: resultsAsDataEnabled(c)
    }
  }, [props.config])

  const mapWidgetId: string | undefined = (useMapWidgetIds as any)?.[0]
  const serviceOk = isServiceUrl(cfg.serviceUrl)
  const hasSource = cfg.sourceLayerId >= 0
  const kinds: TraceKind[] = KIND_ORDER.filter((k: TraceKind) => (k === 'isolation' ? cfg.enableShutoff : cfg.enableConnected))

  const kindName = (k: TraceKind): string => (k === 'isolation' ? t('typeIsolation') : k === 'connected' ? t('typeConnected') : t('typeConnectedValves'))
  const kindDesc = (k: TraceKind): string => (k === 'isolation' ? t('typeIsolationDesc') : k === 'connected' ? t('typeConnectedDesc') : t('typeConnectedValvesDesc'))

  const [tab, setTab] = useState<Tab>('inputs')
  const [selectedKinds, setSelectedKinds] = useState<TraceKind[]>(() => (cfg.enableShutoff ? ['isolation'] : []))
  const [starts, setStarts] = useState<Flag[]>([])
  const [barriers, setBarriers] = useState<Flag[]>([])
  const [pickMode, setPickMode] = useState<PickMode>('')
  const [viewReady, setViewReady] = useState(false)
  const [busy, setBusy] = useState<'' | 'data' | 'trace'>('')
  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [results, setResults] = useState<TraceResult[]>([])
  const [dirtyCount, setDirtyCount] = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)

  const activeKinds = selectedKinds.filter((k: TraceKind) => kinds.indexOf(k) >= 0)

  const viewRef = useRef<any>(null)
  const jmvRef = useRef<JimuMapView | null>(null)
  // Saved map popup state while points are being picked; null when not suppressed.
  const popupRestoreRef = useRef<(() => void) | null>(null)
  // Cancels the network read and the running traces (new work, view change, unmount).
  const dataAbortRef = useRef<AbortController | null>(null)
  const traceAbortRef = useRef<AbortController | null>(null)
  const goToAbortRef = useRef<AbortController | null>(null)
  // The dirty-area check outlives one pick or run; cancelled on view change and unmount only.
  const dirtyAbortRef = useRef<AbortController | null>(null)
  const tabNavRef = useRef<any>(null)
  const modsRef = useRef<Mods | null>(null)
  const dataRef = useRef<NetworkData | null>(null)
  const dataKeyRef = useRef('')
  const resultLayersRef = useRef<any[]>([])
  const flagLayerRef = useRef<any>(null)
  const clickRef = useRef<any>(null)
  const beaconRef = useRef<BeaconHandle | null>(null)
  // Set further down; the view-change handler above it calls through this.
  const publishRef = useRef<(list: TraceResult[]) => Promise<void>>(async () => {})
  const comboRef = useRef<any>(null)
  // The click handler is attached once per pick, so it reads the live lists from here.
  const liveRef = useRef<{ starts: Flag[], barriers: Flag[] }>({ starts, barriers })
  liveRef.current = { starts, barriers }

  useEffect(() => { beaconRef.current = beacon.init(props) }, [])

  // ---- First-run hint (shared help pattern) ----
  const hintKey = `traceNetwork.helpHintDismissed.${id}`
  const [showFirstRunHint, setShowFirstRunHint] = useState<boolean>(() => {
    try { return window.localStorage.getItem(hintKey) !== '1' } catch (_e) { return true }
  })
  const dismissFirstRunHint = useCallback((): void => {
    setShowFirstRunHint(false)
    try { window.localStorage.setItem(hintKey, '1') } catch (_e) { /* private browsing */ }
  }, [hintKey])
  const openHelp = useCallback((): void => {
    setHelpOpen(true)
    dismissFirstRunHint()
    beaconRef.current?.action('help')
  }, [dismissFirstRunHint])
  const closeHelp = useCallback((): void => { setHelpOpen(false) }, [])

  // ---- Trace type picker (calcite-combobox, multiple selection like the Esri widget) ----
  useEffect(() => {
    const el = comboRef.current
    if (!el) return
    const onChange = (): void => {
      const items: any[] = Array.from(el.selectedItems || [])
      setSelectedKinds(items.map((i: any) => String(i.value) as TraceKind))
    }
    el.addEventListener('calciteComboboxChange', onChange)
    return () => { el.removeEventListener('calciteComboboxChange', onChange) }
  })

  // ---- Tabs: keyboard (Enter, Space, arrows) changes the tab without a click event ----
  useEffect(() => {
    const nav = tabNavRef.current
    if (!nav) return
    const onTabChange = (): void => {
      const picked: any = nav.selectedTitle || nav.querySelector('calcite-tab-title[selected]')
      const next = picked?.getAttribute?.('data-tab')
      if (next === 'inputs' || next === 'results') setTab(next)
    }
    nav.addEventListener('calciteTabChange', onTabChange)
    return () => { nav.removeEventListener('calciteTabChange', onTabChange) }
  })

  // ---- Map plumbing ----
  const removeLayers = useCallback((layers: any[]): void => {
    const view = viewRef.current
    for (const layer of layers) {
      if (!layer) continue
      try { view?.map?.remove(layer) } catch (_e) { /* map already gone */ }
      try { layer.destroy() } catch (_e) { /* already destroyed */ }
    }
  }, [])

  const removeResultLayers = useCallback((): void => {
    removeLayers(resultLayersRef.current)
    resultLayersRef.current = []
  }, [removeLayers])

  const removeFlagLayer = useCallback((): void => {
    removeLayers([flagLayerRef.current])
    flagLayerRef.current = null
  }, [removeLayers])

  /**
   * Turns the map's popup off while points are being picked, through the map component
   * (view.popupEnabled only when there is none). The prior state is saved and put back.
   */
  const suppressPopups = useCallback((): void => {
    if (popupRestoreRef.current) return
    const mc: any = (jmvRef.current as any)?.mapComponent
    const view = viewRef.current
    if (mc && 'popupDisabled' in mc) {
      const prior = mc.popupDisabled
      mc.popupDisabled = true
      popupRestoreRef.current = () => { try { mc.popupDisabled = prior } catch (_e) { /* map gone */ } }
    } else if (view && 'popupEnabled' in view) {
      const prior = view.popupEnabled
      view.popupEnabled = false
      popupRestoreRef.current = () => { try { view.popupEnabled = prior } catch (_e) { /* view gone */ } }
    }
  }, [])

  const restorePopups = useCallback((): void => {
    const restore = popupRestoreRef.current
    popupRestoreRef.current = null
    if (restore) restore()
  }, [])

  const abortAll = useCallback((): void => {
    for (const ref of [dataAbortRef, traceAbortRef, goToAbortRef, dirtyAbortRef]) {
      try { ref.current?.abort() } catch (_e) { /* already done */ }
      ref.current = null
    }
  }, [])

  const stopPicking = useCallback((): void => {
    if (clickRef.current) { try { clickRef.current.remove() } catch (_e) { /* view gone */ } }
    clickRef.current = null
    restorePopups()
    const container: any = viewRef.current?.container
    if (container && container.style) container.style.cursor = ''
    setPickMode('')
  }, [restorePopups])

  const onActiveViewChange = useCallback((jmv: JimuMapView): void => {
    stopPicking()
    abortAll()
    removeResultLayers()
    removeFlagLayer()
    setResults([])
    void publishRef.current([])
    setStarts([])
    setBarriers([])
    jmvRef.current = jmv || null
    viewRef.current = jmv ? jmv.view : null
    setViewReady(!!(jmv && jmv.view))
  }, [stopPicking, abortAll, removeResultLayers, removeFlagLayer])

  useEffect(() => {
    return () => {
      for (const ref of [dataAbortRef, traceAbortRef, goToAbortRef, dirtyAbortRef]) {
        try { ref.current?.abort() } catch (_e) { /* already done */ }
        ref.current = null
      }
      if (clickRef.current) { try { clickRef.current.remove() } catch (_e) { /* view gone */ } }
      const restore = popupRestoreRef.current
      popupRestoreRef.current = null
      if (restore) restore()
      const container: any = viewRef.current?.container
      if (container && container.style) container.style.cursor = ''
      for (const layer of [...resultLayersRef.current, flagLayerRef.current]) {
        if (!layer) continue
        try { viewRef.current?.map?.remove(layer) } catch (_e) { /* map already gone */ }
      }
      resultLayersRef.current = []
      flagLayerRef.current = null
    }
  }, [])

  const loadMods = useCallback(async (): Promise<Mods> => {
    if (modsRef.current) return modsRef.current
    const [FeatureLayer, Graphic, Point, esriRequest] = await loadArcGISJSAPIModules([
      'esri/layers/FeatureLayer',
      'esri/Graphic',
      'esri/geometry/Point',
      'esri/request'
    ])
    modsRef.current = { FeatureLayer, Graphic, Point, esriRequest }
    return modsRef.current
  }, [])

  /** Counts the areas waiting for validation. Best effort: a failure only hides the warning. */
  // POST keeps the signed-in user's token in the form body, not in the address.
  const checkDirtyAreas = useCallback(async (mods: Mods, signal: AbortSignal): Promise<void> => {
    try {
      const opts = { method: 'post', responseType: 'json', signal }
      const svc = await mods.esriRequest(cfg.serviceUrl, { ...opts, query: { f: 'json' } })
      const tn = (svc.data?.layers || []).find((l: any) => /trace network/i.test(String(l.type || '')))
      if (!tn) return
      const info = await mods.esriRequest(layerUrl(cfg.serviceUrl, tn.id), { ...opts, query: { f: 'json' } })
      const dirtyId = info.data?.systemLayers?.dirtyAreasLayerId
      if (typeof dirtyId !== 'number') return
      const count = await mods.esriRequest(`${layerUrl(cfg.serviceUrl, dirtyId)}/query`, {
        ...opts, query: { f: 'json', where: '1=1', returnCountOnly: true }
      })
      if (!signal.aborted) setDirtyCount(Number(count.data?.count) || 0)
    } catch (_e) {
      if (!signal.aborted) setDirtyCount(0)
    }
  }, [cfg.serviceUrl])

  /** Reads every feature of the network layers once. The networks this is for are small. */
  const ensureData = useCallback(async (signal?: AbortSignal): Promise<NetworkData> => {
    const view = viewRef.current
    const key = [cfg.serviceUrl, cfg.lineLayerId, cfg.valveLayerId, cfg.sourceLayerId, cfg.otherLayerIds.join('.'), cfg.labelField, view?.spatialReference?.wkid].join('|')
    if (dataRef.current && dataKeyRef.current === key) return dataRef.current
    const mods = await loadMods()
    const data: NetworkData = { byId: {}, lines: [], points: [], valveIds: [], sourceIds: [] }

    const readLayer = async (layerId: number, kind: Kind): Promise<void> => {
      const layer = new mods.FeatureLayer({ url: layerUrl(cfg.serviceUrl, layerId) })
      await layer.load(signal ? { signal } : undefined)
      const fields: any[] = layer.fields || []
      const gidField: string | undefined = layer.globalIdField || fields.find((f: any) => f.type === 'global-id')?.name
      if (!gidField) throw new Error(t('errorNoGlobalId', { layer: String(layerId) }))
      const labelField: string = chooseLabelField({
        fields: fields.map((f: any) => String(f.name)),
        configured: cfg.labelField,
        popupTitle: layer.popupTemplate?.title,
        labelExpressions: (layer.labelingInfo || []).map((l: any) => l?.labelExpressionInfo?.expression || l?.labelExpression),
        displayField: layer.displayField,
        objectIdField: layer.objectIdField
      })
      let start = 0
      for (let page = 0; page < 200; page++) {
        // createQuery keeps any definitionExpression on the layer.
        const q = layer.createQuery()
        q.outFields = [gidField, labelField]
        q.returnGeometry = true
        q.outSpatialReference = view.spatialReference
        q.orderByFields = [layer.objectIdField]
        q.start = start
        q.num = PAGE_SIZE
        const set = await layer.queryFeatures(q, signal ? { signal } : undefined)
        const feats: any[] = set.features || []
        for (const g of feats) {
          if (!g.geometry) continue
          const fid = normId(g.attributes[gidField])
          const raw = g.attributes[labelField]
          const feat: Feat = { id: fid, kind, label: raw == null || raw === '' ? fid : String(raw), geometry: g.geometry }
          data.byId[fid] = feat
          if (kind === 'line') {
            data.lines.push({ id: fid, paths: g.geometry.paths || [] })
          } else {
            data.points.push({ id: fid, x: g.geometry.x, y: g.geometry.y })
            if (kind === 'valve') data.valveIds.push(fid)
            else if (kind === 'source') data.sourceIds.push(fid)
          }
        }
        if (!set.exceededTransferLimit || feats.length === 0) break
        start += feats.length
      }
      try { layer.destroy() } catch (_e) { /* nothing to free */ }
    }

    const jobs: Array<Promise<void>> = [readLayer(cfg.lineLayerId, 'line'), readLayer(cfg.valveLayerId, 'valve')]
    if (hasSource) jobs.push(readLayer(cfg.sourceLayerId, 'source'))
    for (const other of cfg.otherLayerIds) {
      if (other !== cfg.lineLayerId && other !== cfg.valveLayerId && other !== cfg.sourceLayerId) jobs.push(readLayer(other, 'other'))
    }
    await Promise.all(jobs)
    dataRef.current = data
    dataKeyRef.current = key
    try { dirtyAbortRef.current?.abort() } catch (_e) { /* already done */ }
    const dirtyCtrl = new AbortController()
    dirtyAbortRef.current = dirtyCtrl
    void checkDirtyAreas(mods, dirtyCtrl.signal)
    return data
  }, [cfg, hasSource, loadMods, checkDirtyAreas, t])

  const fields = [
    { name: 'OBJECTID', type: 'oid' },
    { name: 'label', type: 'string' },
    { name: 'role', type: 'string' }
  ]
  const lineSymbol = (color: number[], width: number): any => ({ type: 'simple-line', color, width, cap: 'round', join: 'round' })
  const pointSymbol = (color: number[], size: number, style = 'circle'): any => ({ type: 'simple-marker', style, color, size, outline: { color: [255, 255, 255, 1], width: 1.5 } })

  /** Starting points and barriers as their own client-side layer, redrawn on every change. */
  const drawFlags = useCallback(async (startList: Flag[], barrierList: Flag[]): Promise<void> => {
    const view = viewRef.current
    if (!view) return
    const mods = await loadMods()
    removeFlagLayer()
    if (startList.length + barrierList.length === 0) return
    const graphics = [
      ...startList.map((f: Flag) => ({ f, role: 'start' })),
      ...barrierList.map((f: Flag) => ({ f, role: 'barrier' }))
    ].map((item, i: number) => new mods.Graphic({
      geometry: new mods.Point({ x: item.f.x, y: item.f.y, spatialReference: view.spatialReference }),
      attributes: { OBJECTID: i + 1, label: item.f.feat.label, role: item.role }
    }))
    const layer = new mods.FeatureLayer({
      title: t('layerFlags'),
      source: graphics,
      objectIdField: 'OBJECTID',
      fields,
      geometryType: 'point',
      spatialReference: view.spatialReference,
      listMode: 'hide',
      popupTemplate: { title: '{label}' },
      renderer: {
        type: 'unique-value',
        field: 'role',
        defaultSymbol: pointSymbol(COLOR_START, 14),
        uniqueValueInfos: [
          { value: 'start', label: t('legendStart'), symbol: pointSymbol(COLOR_START, 14, 'circle') },
          { value: 'barrier', label: t('legendBarrier'), symbol: pointSymbol(COLOR_BARRIER, 14, 'x') }
        ]
      }
    })
    view.map.add(layer)
    flagLayerRef.current = layer
  }, [loadMods, removeFlagLayer, t])

  useEffect(() => { void drawFlags(starts, barriers) }, [starts, barriers])

  /**
   * Results as data (off unless turned on in settings): hands the last trace to the widget's
   * two output data sources so a Table, List or Chart can show it and data actions can use it.
   * An empty list empties them. The map layers above are separate and are not touched.
   */
  const publishRunRef = useRef(0)
  const publishResults = useCallback(async (list: TraceResult[]): Promise<void> => {
    if (!cfg.resultsAsData) return
    const run = ++publishRunRef.current
    const rows = buildResultRows(list, {
      role: { dry: t('legendDry'), connected: t('legendConnected'), close: t('legendClose'), valve: t('legendValve') },
      kind: { isolation: t('typeIsolation'), connected: t('typeConnected'), connectedValves: t('typeConnectedValves') }
    })
    const dsm = DataSourceManager.getInstance()
    for (const kind of RESULT_KINDS) {
      try {
        const dsId = outputDataSourceId(id, kind)
        let ds: any = dsm.getDataSource(dsId)
        if (!ds) ds = await dsm.createDataSource(dsId)
        if (run !== publishRunRef.current) return
        if (!ds || typeof ds.setSourceFeatures !== 'function') continue
        let features: any[] = []
        if (rows[kind].length) {
          const mods = await loadMods()
          if (run !== publishRunRef.current) return
          features = rows[kind].map((row) => new mods.Graphic({ geometry: row.geometry, attributes: row.attributes }))
        }
        await ds.setSourceFeatures(features, { geometryType: sdkGeometryType(kind) })
        ds.setStatus(DataSourceStatus.Unloaded)
        ds.setCountStatus(DataSourceStatus.Unloaded)
      } catch (e) {
        // An app saved before the setting was turned on has no output data sources yet;
        // opening the widget settings and saving the app creates them.
        beaconRef.current?.error(e, 'results-data')
      }
    }
  }, [cfg.resultsAsData, id, loadMods, t])
  publishRef.current = publishResults
  // Start with empty data so a table wired to it shows no rows, not a loading state.
  useEffect(() => { void publishResults([]) }, [cfg.resultsAsData])

  /** Draws the results as two client-side feature layers (lines and points). */
  const drawResults = useCallback((mods: Mods, list: TraceResult[]): void => {
    const view = viewRef.current
    removeResultLayers()
    if (!view || list.length === 0) return
    const lineItems: Array<{ feat: Feat, role: string }> = []
    const pointItems: Array<{ feat: Feat, role: string }> = []
    for (const r of list) { lineItems.push(...r.lineFeats); pointItems.push(...r.pointFeats) }
    const toGraphics = (items: Array<{ feat: Feat, role: string }>): any[] => items.map((item, i: number) => new mods.Graphic({
      geometry: item.feat.geometry,
      attributes: { OBJECTID: i + 1, label: item.feat.label, role: item.role }
    }))
    const lineLayer = new mods.FeatureLayer({
      title: t('layerLines'),
      source: toGraphics(lineItems),
      objectIdField: 'OBJECTID',
      fields,
      geometryType: 'polyline',
      spatialReference: view.spatialReference,
      listMode: 'hide',
      popupTemplate: { title: '{label}' },
      renderer: {
        type: 'unique-value',
        field: 'role',
        defaultSymbol: lineSymbol(COLOR_CONNECTED, 4),
        uniqueValueInfos: [
          { value: 'dry', label: t('legendDry'), symbol: lineSymbol(COLOR_DRY, 5) },
          { value: 'connected', label: t('legendConnected'), symbol: lineSymbol(COLOR_CONNECTED, 4) }
        ]
      }
    })
    const pointLayer = new mods.FeatureLayer({
      title: t('layerPoints'),
      source: toGraphics(pointItems),
      objectIdField: 'OBJECTID',
      fields,
      geometryType: 'point',
      spatialReference: view.spatialReference,
      listMode: 'hide',
      popupTemplate: { title: '{label}' },
      renderer: {
        type: 'unique-value',
        field: 'role',
        defaultSymbol: pointSymbol(COLOR_VALVE, 9),
        uniqueValueInfos: [
          { value: 'close', label: t('legendClose'), symbol: pointSymbol(COLOR_CLOSE, 14) },
          { value: 'valve', label: t('legendValve'), symbol: pointSymbol(COLOR_VALVE, 9) }
        ]
      }
    })
    // Result layers go under the flags so the starting points stay visible.
    const flagIndex = flagLayerRef.current ? view.map.layers.indexOf(flagLayerRef.current) : -1
    if (flagIndex >= 0) {
      view.map.add(lineLayer, flagIndex)
      view.map.add(pointLayer, flagIndex + 1)
    } else {
      view.map.addMany([lineLayer, pointLayer])
    }
    resultLayersRef.current = [lineLayer, pointLayer]
  }, [removeResultLayers, t])

  const zoomTo = useCallback((target: any, close: boolean): void => {
    const view = viewRef.current
    if (!view || !target) return
    // A new zoom cancels the one still moving.
    try { goToAbortRef.current?.abort() } catch (_e) { /* already done */ }
    const ctrl = new AbortController()
    goToAbortRef.current = ctrl
    try {
      const goal = close ? { target, scale: Math.min(Number(view.scale) || 1200, 1200) } : target
      Promise.resolve(view.goTo(goal, { signal: ctrl.signal })).catch(() => { /* cancelled or view busy */ })
    } catch (_e) { /* view closed */ }
  }, [])

  // ---- Adding starting points and barriers ----
  const startPicking = useCallback(async (mode: PickMode): Promise<void> => {
    const view = viewRef.current
    if (!view || busy) return
    if (pickMode === mode) { stopPicking(); return }
    setErrorMsg('')
    setBusy('data')
    try { dataAbortRef.current?.abort() } catch (_e) { /* already done */ }
    const ctrl = new AbortController()
    dataAbortRef.current = ctrl
    let data: NetworkData
    try {
      data = await ensureData(ctrl.signal)
    } catch (e) {
      if (isAbortError(e) || ctrl.signal.aborted) { setBusy(''); return }
      beaconRef.current?.error(e, 'load-network')
      const msg = t('errorData', { detail: errorText(e) })
      setErrorMsg(msg)
      setStatusMsg(msg)
      setBusy('')
      return
    }
    setBusy('')
    if (clickRef.current) { try { clickRef.current.remove() } catch (_e) { /* view gone */ } }
    clickRef.current = view.on('click', (evt: any) => {
      // Keeps the map's own popup from opening while points are being added.
      evt.stopPropagation()
      const p = evt.mapPoint
      if (!p) return
      const reach = (Number(view.resolution) || 1) * PICK_PIXELS
      const hit = pickFeature(p.x, p.y, data.points, data.lines, reach)
      if (!hit) { setStatusMsg(t('statusNoFeature')); return }
      const feat = data.byId[hit.id]
      const live = liveRef.current
      const all = [...live.starts, ...live.barriers]
      if (all.some((f: Flag) => f.feat.id === feat.id)) { setStatusMsg(t('statusAlreadyAdded', { label: feat.label })); return }
      const fx = hit.edge ? p.x : feat.geometry.x
      const fy = hit.edge ? p.y : feat.geometry.y
      const flag: Flag = { feat, edge: hit.edge, x: fx, y: fy }
      if (mode === 'start') setStarts((prev: Flag[]) => [...prev, flag])
      else setBarriers((prev: Flag[]) => [...prev, flag])
      setStatusMsg(t('statusAdded', { label: feat.label }))
      beaconRef.current?.action(mode === 'start' ? 'add-start' : 'add-barrier')
    })
    suppressPopups()
    if (view.container && view.container.style) view.container.style.cursor = 'crosshair'
    setPickMode(mode)
    setStatusMsg(t('clickToAdd'))
  }, [busy, pickMode, ensureData, stopPicking, suppressPopups, t])

  const removeFlag = useCallback((mode: PickMode, fid: string): void => {
    if (mode === 'start') setStarts((prev: Flag[]) => prev.filter((f: Flag) => f.feat.id !== fid))
    else setBarriers((prev: Flag[]) => prev.filter((f: Flag) => f.feat.id !== fid))
  }, [])

  const resetInputs = useCallback((): void => {
    stopPicking()
    setStarts([])
    setBarriers([])
    setErrorMsg('')
  }, [stopPicking])

  const clearResults = useCallback((): void => {
    removeResultLayers()
    setResults([])
    void publishResults([])
    setStatusMsg(t('statusCleared'))
    setTab('inputs')
  }, [removeResultLayers, publishResults, t])

  // ---- Running ----
  const runTraces = useCallback(async (): Promise<void> => {
    if (activeKinds.length === 0) { setErrorMsg(t('needTraceType')); return }
    if (starts.length === 0) { setErrorMsg(t('needStartingPoint')); return }
    stopPicking()
    try { traceAbortRef.current?.abort() } catch (_e) { /* already done */ }
    const ctrl = new AbortController()
    traceAbortRef.current = ctrl
    const signal = ctrl.signal
    setBusy('trace')
    setErrorMsg('')
    setStatusMsg(t('working'))
    try {
      const mods = await loadMods()
      const data = await ensureData(signal)
      const run: RunTrace = async (s: TraceStart[], b: string[]): Promise<Set<string>> => {
        const res = await mods.esriRequest(traceUrl(cfg.serviceUrl), {
          method: 'post',
          responseType: 'json',
          signal,
          query: buildTraceParams(s, b, cfg.gdbVersion)
        })
        return parseTraceElements(res.data, t('errorNoResult'))
      }
      const startList: TraceStart[] = starts.map((f: Flag) => ({ globalId: f.feat.id, edge: f.edge }))
      const barrierIds = barriers.map((f: Flag) => f.feat.id)
      const startSet = new Set(starts.map((f: Flag) => f.feat.id))
      const byLabel = (a: Feat, b: Feat): number => a.label.localeCompare(b.label, undefined, { numeric: true })
      const out: TraceResult[] = []

      for (const kind of activeKinds) {
        const counts: Counts = { pipes: 0, valves: 0, sources: 0, other: 0 }
        const lineFeats: Array<{ feat: Feat, role: string }> = []
        const pointFeats: Array<{ feat: Feat, role: string }> = []
        const notes: string[] = []
        let listed: Feat[] = []
        let notNeededCount = 0
        const tally = (f: Feat): void => {
          if (f.kind === 'line') counts.pipes++
          else if (f.kind === 'valve') counts.valves++
          else if (f.kind === 'source') counts.sources++
          else counts.other++
        }

        if (kind === 'isolation') {
          const plan = await planShutoff(run, startList, data.valveIds, hasSource ? data.sourceIds : [], barrierIds)
          plan.dry.forEach((fid: string) => {
            const f = data.byId[fid]
            if (!f || f.kind === 'valve') return
            tally(f)
            if (f.kind === 'line') lineFeats.push({ feat: f, role: 'dry' })
          })
          listed = plan.close.map((fid: string) => data.byId[fid]).filter(Boolean).sort(byLabel)
          counts.valves = listed.length
          for (const f of listed) pointFeats.push({ feat: f, role: 'close' })
          notNeededCount = plan.notNeeded.length
          if (plan.sourceInside) notes.push(t('sourceInside'))
          else if (plan.fed === null) notes.push(t('noSourceLayer'))
          else if (plan.fed === false) notes.push(t('notFed'))
          if (plan.noValves) notes.push(plan.fed ? t('noValves') : t('noValvesNoSource'))
        } else {
          const plan = await planConnected(run, startList, data.valveIds, kind === 'connectedValves', barrierIds)
          plan.reached.forEach((fid: string) => {
            const f = data.byId[fid]
            if (!f || barrierIds.indexOf(fid) >= 0) return
            tally(f)
            if (f.kind === 'line') lineFeats.push({ feat: f, role: 'connected' })
          })
          listed = plan.valves.map((fid: string) => data.byId[fid]).filter((f: Feat) => f && !startSet.has(f.id)).sort(byLabel)
          for (const f of listed) pointFeats.push({ feat: f, role: 'valve' })
        }
        out.push({ kind, counts, valves: listed, notNeededCount, notes, lineFeats, pointFeats })
        beaconRef.current?.action('trace', kind)
      }

      if (signal.aborted) return
      drawResults(mods, out)
      void publishResults(out)
      setResults(out)
      setTab('results')
      setStatusMsg(t('statusDone'))
      const extent = [...out.flatMap((r: TraceResult) => r.lineFeats), ...out.flatMap((r: TraceResult) => r.pointFeats)].map((i) => i.feat.geometry)
      if (extent.length) zoomTo(extent, false)
    } catch (e) {
      // A cancelled run (new run, view change, widget closed) is not a failure.
      if (isAbortError(e) || signal.aborted) return
      beaconRef.current?.error(e, 'trace')
      const msg = t('errorTrace', { detail: errorText(e) })
      setErrorMsg(msg)
      setStatusMsg(msg)
    } finally {
      if (traceAbortRef.current === ctrl) traceAbortRef.current = null
      setBusy('')
    }
  }, [activeKinds, starts, barriers, cfg, hasSource, loadMods, ensureData, drawResults, publishResults, stopPicking, zoomTo, t])

  const copyList = useCallback(async (r: TraceResult): Promise<void> => {
    const heading = r.kind === 'isolation'
      ? t('closeHeading', { count: String(r.valves.length) })
      : t('valvesHeading', { count: String(r.valves.length) })
    const text = [kindName(r.kind), heading, ...r.valves.map((v: Feat) => v.label)].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setStatusMsg(t('listCopied'))
      beaconRef.current?.action('copy-list')
    } catch (e) {
      setStatusMsg(t('copyFailed'))
    }
  }, [t])

  // ---- Help guide ----
  const helpFeatures: HelpFeatures = {
    isolation: cfg.enableShutoff,
    connected: cfg.enableConnected,
    copy: cfg.enableCopy,
    resultsAsData: cfg.resultsAsData,
    hasSource,
    labels: {
      types: t('traceTypes', { count: String(kinds.length) }).replace(/\s*\(.*\)$/, ''),
      starts: t('startingPoints', { count: '0' }).replace(/\s*\(.*\)$/, ''),
      add: t('addPoint'),
      run: t('runTrace'),
      results: t('tabResults'),
      reset: t('resetInputs'),
      isolation: t('typeIsolation'),
      connected: t('typeConnected'),
      connectedValves: t('typeConnectedValves'),
      copy: t('copyList'),
      clear: t('clearResults')
    }
  }

  // ---- Render ----
  const setupMessage = !serviceOk ? t('needService') : !mapWidgetId ? t('needMap') : kinds.length === 0 ? t('needMode') : ''
  const noteStyle: React.CSSProperties = { margin: '0 0 8px 0' }
  const swatch = (color: number[], round: boolean): React.ReactElement => (
    <span aria-hidden="true" style={{ display: 'inline-block', flex: '0 0 auto', width: round ? '12px' : '18px', height: round ? '12px' : '4px', borderRadius: round ? '50%' : '2px', background: rgba(color) }} />
  )

  const flagList = (mode: PickMode, list: Flag[]): React.ReactElement | null => {
    if (list.length === 0) return null
    return (
      <calcite-list label={mode === 'start' ? t('startingPoints', { count: String(list.length) }) : t('barriers', { count: String(list.length) })} scale="s" style={{ marginBottom: '8px' }}>
        {list.map((f: Flag) => (
          <calcite-list-item
            key={f.feat.id}
            label={f.feat.label}
            description={f.feat.kind === 'line' ? t('layerPipes') : f.feat.kind === 'valve' ? t('layerValves') : f.feat.kind === 'source' ? t('layerSources') : t('layerOther')}
            oncalciteListItemSelect={() => { zoomTo(f.feat.geometry, true) }}
          >
            <calcite-icon slot="content-start" icon={mode === 'start' ? 'pin-tear-f' : 'x-circle-f'} scale="s" style={{ color: rgba(mode === 'start' ? COLOR_START : COLOR_BARRIER) }} />
            <calcite-action
              slot="actions-end"
              icon="x"
              scale="s"
              text={t('removePoint', { label: f.feat.label })}
              label={t('removePoint', { label: f.feat.label })}
              onClick={(e: any) => { e.stopPropagation(); removeFlag(mode, f.feat.id) }}
            />
          </calcite-list-item>
        ))}
      </calcite-list>
    )
  }

  const addButton = (mode: PickMode): React.ReactElement => (
    <div style={{ display: 'flex', justifyContent: 'center' }}>
      <calcite-button
        appearance={pickMode === mode ? 'solid' : 'outline'}
        kind="brand"
        scale="s"
        iconStart={pickMode === mode ? 'check' : 'pin-plus'}
        disabled={!viewReady || busy !== ''}
        onClick={() => { void startPicking(mode) }}
      >
        {pickMode === mode ? t('stopAdding') : t('addPoint')}
      </calcite-button>
    </div>
  )

  const renderInputs = (): React.ReactElement => (
    <div>
      <calcite-block heading={t('traceTypes', { count: String(activeKinds.length) })} collapsible expanded open>
        <calcite-combobox
          ref={comboRef}
          label={t('traceTypes', { count: String(activeKinds.length) })}
          placeholder={t('traceTypesPlaceholder')}
          selectionMode="multiple"
          scale="s"
          disabled={busy !== ''}
        >
          {kinds.map((k: TraceKind) => (
            <calcite-combobox-item
              key={k}
              value={k}
              heading={kindName(k)}
              textLabel={kindName(k)}
              description={kindDesc(k)}
              selected={activeKinds.indexOf(k) >= 0}
            />
          ))}
        </calcite-combobox>
      </calcite-block>

      <calcite-block heading={t('startingPoints', { count: String(starts.length) })} collapsible expanded open>
        {starts.length === 0 && <p style={{ margin: '0 0 8px 0', fontSize: '13px', color: tokens.textSecondary }}>{t('startingPointsHint')}</p>}
        {flagList('start', starts)}
        {addButton('start')}
      </calcite-block>

      <calcite-block heading={t('barriers', { count: String(barriers.length) })} collapsible expanded open>
        {barriers.length === 0 && <p style={{ margin: '0 0 8px 0', fontSize: '13px', color: tokens.textSecondary }}>{t('barriersHint')}</p>}
        {flagList('barrier', barriers)}
        {addButton('barrier')}
      </calcite-block>

      {pickMode !== '' && (
        <p style={{ margin: '8px 12px 0 12px', fontSize: '13px', fontWeight: 600, color: tokens.primary }}>{t('clickToAdd')}</p>
      )}

      {errorMsg && (
        <div style={{ padding: '8px 12px 0 12px' }}>
          <calcite-notice open kind="danger" scale="s" width="full" icon>
            <div slot="message" role="alert">{errorMsg}</div>
          </calcite-notice>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', padding: '12px' }}>
        <calcite-button
          round
          kind="brand"
          iconStart="play-f"
          loading={busy === 'trace'}
          disabled={busy !== '' || activeKinds.length === 0 || starts.length === 0}
          onClick={() => { void runTraces() }}
        >
          {t('runTrace')}
        </calcite-button>
        {(starts.length > 0 || barriers.length > 0) && (
          <calcite-button appearance="transparent" kind="neutral" scale="s" iconStart="reset" disabled={busy !== ''} onClick={resetInputs}>
            {t('resetInputs')}
          </calcite-button>
        )}
      </div>
    </div>
  )

  const countRow = (label: string, count: number, color: number[] | null, round: boolean): React.ReactElement | null => {
    if (count <= 0) return null
    return (
      <calcite-list-item label={label} value={label} nonInteractive>
        {color && <span slot="content-start" style={{ display: 'flex' }}>{swatch(color, round)}</span>}
        <calcite-chip slot="content-end" scale="s" appearance="outline-fill" label={String(count)}>{String(count)}</calcite-chip>
      </calcite-list-item>
    )
  }

  const renderResult = (r: TraceResult): React.ReactElement => {
    const iso = r.kind === 'isolation'
    const summary = iso
      ? t('resultSummaryIsolation', { valves: String(r.valves.length), pipes: String(r.counts.pipes) })
      : t('resultSummaryConnected', { pipes: String(r.counts.pipes), valves: String(r.counts.valves) })
    const extent = [...r.lineFeats, ...r.pointFeats].map((i) => i.feat.geometry)
    return (
      <calcite-block key={r.kind} heading={kindName(r.kind)} description={summary} collapsible expanded open>
        <calcite-action
          slot="control"
          icon="zoom-to-object"
          scale="s"
          text={t('zoomToResults')}
          label={t('zoomToResults')}
          onClick={(e: any) => { e.stopPropagation(); zoomTo(extent, false) }}
        />
        {r.notes.map((note: string, i: number) => (
          <calcite-notice key={i} open kind="warning" scale="s" width="full" icon style={noteStyle}>
            <div slot="message">{note}</div>
          </calcite-notice>
        ))}
        <div style={{ fontSize: '12px', fontWeight: 600, margin: '4px 0', color: tokens.textSecondary }}>{t('featureCounts')}</div>
        <calcite-list label={t('featureCounts')} scale="s" style={{ marginBottom: '8px' }}>
          {countRow(t('layerPipes'), r.counts.pipes, iso ? COLOR_DRY : COLOR_CONNECTED, false)}
          {countRow(t('layerValves'), r.counts.valves, iso ? COLOR_CLOSE : COLOR_VALVE, true)}
          {countRow(t('layerSources'), r.counts.sources, null, true)}
          {countRow(t('layerOther'), r.counts.other, null, true)}
        </calcite-list>
        {iso && r.notNeededCount > 0 && (
          <p style={{ margin: '0 0 8px 0', fontSize: '12px', color: tokens.textSecondary }}>{t('notNeededCount', { count: String(r.notNeededCount) })}</p>
        )}

        {r.valves.length > 0 && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '4px 0' }}>
              <span style={{ flex: 1, fontSize: '12px', fontWeight: 600, color: tokens.textSecondary }}>
                {iso ? t('closeHeading', { count: String(r.valves.length) }) : t('valvesHeading', { count: String(r.valves.length) })}
              </span>
              {cfg.enableCopy && (
                <calcite-button appearance="transparent" kind="brand" scale="s" iconStart="copy-to-clipboard" onClick={() => { void copyList(r) }}>
                  {t('copyList')}
                </calcite-button>
              )}
            </div>
            <calcite-list label={iso ? t('closeHeading', { count: String(r.valves.length) }) : t('valvesHeading', { count: String(r.valves.length) })} scale="s" selectionMode="none">
              {r.valves.map((v: Feat) => (
                <calcite-list-item
                  key={v.id}
                  label={v.label}
                  oncalciteListItemSelect={() => { zoomTo(v.geometry, true) }}
                >
                  <span slot="content-start" style={{ display: 'flex' }}>{swatch(iso ? COLOR_CLOSE : COLOR_VALVE, true)}</span>
                  <calcite-action slot="actions-end" icon="zoom-to-object" scale="s" text={t('zoomToValve', { label: v.label })} label={t('zoomToValve', { label: v.label })} onClick={(e: any) => { e.stopPropagation(); zoomTo(v.geometry, true) }} />
                </calcite-list-item>
              ))}
            </calcite-list>
          </div>
        )}
        {iso && <p style={{ margin: '8px 0 0 0', fontSize: '12px', lineHeight: 1.5, color: tokens.textSecondary }}>{t('checkFirst')}</p>}
      </calcite-block>
    )
  }

  const renderResults = (): React.ReactElement => (
    <div>
      {results.length === 0 && (
        <p style={{ margin: 0, padding: '16px 12px', fontSize: '13px', color: tokens.textSecondary }}>{t('noResults')}</p>
      )}
      {results.length > 0 && dirtyCount > 0 && (
        <div style={{ padding: '10px 12px 0 12px' }}>
          <calcite-notice open kind="warning" scale="s" width="full" icon>
            <div slot="message">{t('dirtyAreas', { count: String(dirtyCount) })}</div>
          </calcite-notice>
        </div>
      )}
      {results.map(renderResult)}
      {results.length > 0 && (
        <div style={{ padding: '12px' }}>
          <calcite-button appearance="outline" kind="neutral" width="full" scale="s" iconStart="trash" onClick={clearResults}>
            {t('clearResults')}
          </calcite-button>
        </div>
      )}
    </div>
  )

  return (
    <div
      className="jimu-widget widget-trace-network"
      aria-busy={busy !== ''}
      style={{ position: 'relative', display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', background: tokens.surface, color: tokens.text }}
    >
      {mapWidgetId && (
        <JimuMapViewComponent useMapWidgetId={mapWidgetId} onActiveViewChange={onActiveViewChange} />
      )}

      <div role="status" aria-live="polite" aria-atomic="true" style={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{statusMsg}</div>

      <HelpPopup
        open={helpOpen}
        onClose={closeHelp}
        sections={buildHelpSections(t, helpFeatures)}
        title={t('helpTitle')}
        intro={t('helpIntro')}
        searchPlaceholder={t('helpSearchPlaceholder')}
        noMatches={t('helpNoMatches')}
        closeLabel={t('close')}
      />

      {setupMessage && (
        <p style={{ margin: 0, padding: '12px 14px', fontSize: '13px', lineHeight: 1.5, color: tokens.textSecondary }}>{setupMessage}</p>
      )}

      {!setupMessage && (
        <React.Fragment>
          <div style={{ display: 'flex', alignItems: 'stretch', borderBottom: `1px solid ${tokens.divider}` }}>
            <calcite-tab-nav ref={tabNavRef} style={{ flex: 1 }}>
              <calcite-tab-title data-tab="inputs" selected={tab === 'inputs'} onClick={() => { setTab('inputs') }}>{t('tabInputs')}</calcite-tab-title>
              <calcite-tab-title data-tab="results" selected={tab === 'results'} onClick={() => { setTab('results') }}>{t('tabResults')}</calcite-tab-title>
            </calcite-tab-nav>
            {cfg.showHelp && (
              <Button size="sm" type="tertiary" icon onClick={openHelp} title={t('helpTitle')} aria-label={t('helpTitle')} style={{ alignSelf: 'center', marginRight: '4px' }}>
                <CalciteIcon icon="question" scale="s" />
              </Button>
            )}
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {cfg.showHelp && showFirstRunHint && (
              <div style={{ paddingTop: '10px' }}>
                <FirstRunHint
                  title={t('firstRunTitle')}
                  body={t('firstRunBody')}
                  linkLabel={t('firstRunHelpLink')}
                  dismissLabel={t('firstRunDismiss')}
                  onOpenHelp={openHelp}
                  onDismiss={dismissFirstRunHint}
                />
              </div>
            )}
            {busy === 'data' && (
              <div style={{ padding: '8px 12px' }}>
                <calcite-loader inline label={t('loadingData')} scale="s" /> <span style={{ fontSize: '13px', color: tokens.textSecondary }}>{t('loadingData')}</span>
              </div>
            )}
            {tab === 'inputs' ? renderInputs() : renderResults()}
          </div>
        </React.Fragment>
      )}
    </div>
  )
}
