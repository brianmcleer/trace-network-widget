const { test } = require('node:test')
const assert = require('node:assert/strict')
const { loadTs } = require('./load-ts.cjs')
const T = loadTs('src/runtime/trace.ts')

/* A small pressurized loop, the same shape of problem as an irrigation system.

     PUMP - p1 - V1 - p2 - V2 - p3 - V3 - p6 (dead end)
            |                   |
            p4 ------ V4 ------ p5          (second way round, so water has two sides)

   Junction names are lower case here on purpose: ids must compare without case or braces. */
const edges = [
  ['pump', 'p1'], ['p1', 'v1'], ['v1', 'p2'], ['p2', 'v2'], ['v2', 'p3'],
  ['p3', 'v3'], ['v3', 'p6'], ['p1', 'p4'], ['p4', 'v4'], ['v4', 'p5'], ['p5', 'p3'],
  ['island-a', 'v9'], ['v9', 'island-b']
]
const valves = ['v1', 'v2', 'v3', 'v4', 'v9']
const up = s => T.normId(s)
const graph = {}
for (const [a, b] of edges) { (graph[up(a)] ||= []).push(up(b)); (graph[up(b)] ||= []).push(up(a)) }

/* Same rules as the server's Connected trace with includeBarriers: a barrier is returned
   but the trace does not pass through it. */
const calls = []
const run = async (starts, barriers) => {
  calls.push({ starts, barriers })
  const stop = new Set(barriers.map(up))
  const seen = new Set()
  const queue = starts.map(s => up(s.globalId))
  while (queue.length) {
    const n = queue.shift()
    if (seen.has(n)) continue
    seen.add(n)
    if (stop.has(n)) continue
    for (const m of graph[n] || []) queue.push(m)
  }
  return seen
}

test('ids compare without braces or case', () => {
  assert.equal(T.normId('{7d3ef706-7cee-407d-9b0c-f7db093f0566}'), '7D3EF706-7CEE-407D-9B0C-F7DB093F0566')
  assert.equal(T.toGuid('7d3ef706-7cee-407d-9b0c-f7db093f0566'), '{7D3EF706-7CEE-407D-9B0C-F7DB093F0566}')
})

test('service addresses are cleaned and turned into the trace endpoint', () => {
  const u = 'https://host/arcgis/rest/services/Folder/Net/FeatureServer'
  assert.equal(T.cleanServiceUrl(u + '/3/?f=json'), u)
  assert.equal(T.traceUrl(u + '/'), 'https://host/arcgis/rest/services/Folder/Net/TraceNetworkServer/trace')
  assert.equal(T.layerUrl(u, 4), u + '/4')
  assert.ok(T.isServiceUrl(u))
  assert.ok(!T.isServiceUrl('https://host/arcgis/rest/services/Folder/Net'))
})

test('trace request: lines get percentAlong, barriers are marked, version is optional', () => {
  const p = T.buildTraceParams([{ globalId: 'aa', edge: true }, { globalId: 'bb' }], ['cc'], 'sde.DEFAULT')
  assert.equal(p.f, 'json')
  assert.equal(p.traceType, 'connected')
  assert.equal(p.gdbVersion, 'sde.DEFAULT')
  assert.deepEqual(JSON.parse(p.traceLocations), [
    { traceLocationType: 'startingPoint', globalId: '{AA}', percentAlong: 0.5 },
    { traceLocationType: 'startingPoint', globalId: '{BB}' },
    { traceLocationType: 'barrier', globalId: '{CC}' }
  ])
  assert.equal(JSON.parse(p.traceConfiguration).includeBarriers, true)
  assert.equal(JSON.parse(p.resultTypes)[0].type, 'elements')
  assert.equal(T.buildTraceParams([], [], ' ').gdbVersion, undefined)
})

test('trace response: ids are read, server errors are thrown with their message', () => {
  const ok = T.parseTraceElements({ traceResults: { elements: [{ networkSourceId: 6, globalId: '{ab}', objectId: 1 }, { globalId: '{CD}' }] } })
  assert.deepEqual([...ok], ['AB', 'CD'])
  assert.throws(() => T.parseTraceElements({ error: { code: 400, message: 'Invalid trace location.', details: ['x'] } }), /Invalid trace location\. x/)
  assert.throws(() => T.parseTraceElements({ success: false }, 'The trace returned no result.'), /no result/)
  // The fallback text comes from the caller's translations, not from trace.ts.
  assert.throws(() => T.parseTraceElements(null, 'Kein Ergebnis.'), /^Error: Kein Ergebnis\.$/)
})

test('shutoff on a loop: both sides are closed and the far valve is not needed', async () => {
  calls.length = 0
  const plan = await T.planShutoff(run, [{ globalId: 'p3', edge: true }], valves, ['pump'])
  assert.equal(plan.fed, true)
  assert.deepEqual(plan.close.sort(), ['V2', 'V4'])
  // V3 is around the section too, but once V2 and V4 close no water reaches it.
  assert.deepEqual(plan.notNeeded, ['V3'])
  for (const id of ['P3', 'P5', 'P6']) assert.ok(plan.dry.has(id), id)
  for (const id of ['P1', 'P2', 'P4', 'V2', 'V4', 'PUMP']) assert.ok(!plan.dry.has(id), id)
  assert.equal(calls.length, 3)
  assert.equal(calls[0].starts[0].edge, true)
})

test('shutoff next to the pump: no valve in between, shut off at the pump', async () => {
  const plan = await T.planShutoff(run, [{ globalId: 'p1', edge: true }], valves, ['pump'])
  assert.equal(plan.sourceInside, true)
  assert.deepEqual(plan.close.sort(), ['V1', 'V4'])
})

test('shutoff with no valves around the pipe', async () => {
  const plan = await T.planShutoff(run, [{ globalId: 'p3', edge: true }], [], ['pump'])
  assert.equal(plan.noValves, true)
  assert.deepEqual(plan.close, [])
})

test('shutoff on a part no pump reaches: every valve around it, flagged not fed', async () => {
  const plan = await T.planShutoff(run, [{ globalId: 'island-a', edge: true }], valves, ['pump'])
  assert.equal(plan.fed, false)
  assert.deepEqual(plan.close, ['V9'])
  assert.ok(plan.dry.has('ISLAND-A'))
})

test('shutoff with no source layer: one trace, every valve around the section', async () => {
  calls.length = 0
  const plan = await T.planShutoff(run, [{ globalId: 'p3', edge: true }], valves, [])
  assert.equal(plan.fed, null)
  assert.deepEqual(plan.close.sort(), ['V2', 'V3', 'V4'])
  assert.equal(calls.length, 1)
})

test('connected trace: whole network, or only up to the valves', async () => {
  const all = await T.planConnected(run, [{ globalId: 'p3', edge: true }], valves, false)
  assert.ok(all.reached.has('PUMP') && all.reached.has('P6'))
  assert.ok(!all.reached.has('ISLAND-A'))
  assert.deepEqual(all.valves.sort(), ['V1', 'V2', 'V3', 'V4'])
  const near = await T.planConnected(run, [{ globalId: 'p3', edge: true }], valves, true)
  assert.ok(near.reached.has('P5') && !near.reached.has('P2'))
  assert.deepEqual(near.valves.sort(), ['V2', 'V3', 'V4'])
})

test('shutoff with two starting points covers both sections', async () => {
  const plan = await T.planShutoff(run, [{ globalId: 'p2', edge: true }, { globalId: 'p6', edge: true }], valves, ['pump'])
  assert.equal(plan.fed, true)
  assert.deepEqual(plan.close.sort(), ['V1', 'V2', 'V3'])
  assert.ok(plan.dry.has('P2') && plan.dry.has('P6'))
})

test('a user barrier counts as closed: the valve behind it is not needed', async () => {
  // V4 is already shut in the field, so only V2 has water behind it.
  const plan = await T.planShutoff(run, [{ globalId: 'p3', edge: true }], ['v1', 'v2', 'v3', 'v9'], ['pump'], ['v4'])
  assert.deepEqual(plan.close, ['V2'])
  assert.ok(!plan.dry.has('V4'))
})

test('a valve picked as the starting point is part of the section, not a wall', async () => {
  const plan = await T.planShutoff(run, [{ globalId: 'v3' }], valves, ['pump'])
  assert.deepEqual(plan.close.sort(), ['V2', 'V4'])
  assert.ok(plan.dry.has('P6'))
})

test('connected trace stops at user barriers', async () => {
  const r = await T.planConnected(run, [{ globalId: 'p3', edge: true }], valves, false, ['p5', 'v2'])
  assert.ok(r.reached.has('P6'))
  assert.ok(!r.reached.has('P4') && !r.reached.has('P2'))
})

test('pick prefers a valve under the click, otherwise the nearest pipe', () => {
  const points = [{ id: 'V', x: 5, y: 0 }]
  const lines = [{ id: 'L', paths: [[[0, 0], [10, 0]]] }]
  assert.deepEqual(T.pickFeature(5.5, 0.5, points, lines, 3), { id: 'V', edge: false })
  assert.deepEqual(T.pickFeature(1, 1, points, lines, 3), { id: 'L', edge: true })
  assert.equal(T.pickFeature(1, 20, points, lines, 3), null)
  assert.equal(T.nearestPoint(0, 0, [], 3), null)
})

test('nearest line: closest within reach wins, nothing when the click is too far', () => {
  const lines = [
    { id: 'A', paths: [[[0, 0], [10, 0]]] },
    { id: 'B', paths: [[[0, 5], [10, 5]], [[10, 5], [10, 20]]] }
  ]
  assert.equal(T.nearestLine(5, 1, lines, 3), 'A')
  assert.equal(T.nearestLine(5, 4, lines, 3), 'B')
  assert.equal(T.nearestLine(12, 15, lines, 3), 'B')
  assert.equal(T.nearestLine(5, 40, lines, 3), null)
  assert.equal(T.nearestLine(1, 1, [], 3), null)
})

test('layer guess reads the Ridges style service and skips the network system layers', () => {
  const g = T.guessLayers([
    { id: 0, name: 'Ridges Irrigation Pumps', geometryType: 'esriGeometryPoint', type: 'Feature Layer' },
    { id: 1, name: 'Ridges Irrigation Valves', geometryType: 'esriGeometryPoint', type: 'Feature Layer' },
    { id: 2, name: 'Ridges Irrigation Fittings', geometryType: 'esriGeometryPoint', type: 'Feature Layer' },
    { id: 3, name: 'Ridges Irrigation Pipes', geometryType: 'esriGeometryPolyline', type: 'Feature Layer' },
    { id: 4, name: 'RidgesTN Trace Network', type: 'Trace Network Layer' },
    { id: 5, name: 'Point Errors', geometryType: 'esriGeometryPoint', type: 'Feature Layer' },
    { id: 6, name: 'Line Errors', geometryType: 'esriGeometryPolyline', type: 'Feature Layer' },
    { id: 7, name: 'System Junctions', geometryType: 'esriGeometryPoint', type: 'Feature Layer' },
    { id: 8, name: 'Dirty Areas', geometryType: 'esriGeometryPolygon', type: 'Feature Layer' }
  ])
  assert.deepEqual(g, { lineLayerId: 3, valveLayerId: 1, sourceLayerId: 0, otherLayerIds: [2] })
  assert.deepEqual(T.guessLayers([]), { lineLayerId: null, valveLayerId: null, sourceLayerId: null, otherLayerIds: [] })
})

test('id lists accept text or arrays and drop anything that is not a layer number', () => {
  assert.deepEqual(T.parseIdList('2, 5 x 7'), [2, 5, 7])
  assert.deepEqual(T.parseIdList([2, '3', -1, 1.5]), [2, 3])
  assert.deepEqual(T.parseIdList(null), [])
})

test('cancelled requests are told apart from failed ones', () => {
  assert.ok(T.isAbortError({ name: 'AbortError', message: 'Aborted' }))
  assert.ok(T.isAbortError({ name: 'request:abort' }))
  assert.ok(T.isAbortError({ code: 20 }))
  assert.ok(!T.isAbortError(new Error('Invalid trace location.')))
  assert.ok(!T.isAbortError(null))
  const ctrl = new AbortController(); ctrl.abort()
  assert.ok(T.isAbortError(ctrl.signal.reason))
})

test('label templates and expressions name their fields', () => {
  assert.deepEqual(T.fieldsInTemplate('Valve {assetid} ({status})'), ['assetid', 'status'])
  assert.deepEqual(T.fieldsInTemplate('$feature.AssetID + " " + $feature["Size"]'), ['AssetID', 'Size'])
  assert.deepEqual(T.fieldsInTemplate('[facilityid]'), ['facilityid'])
  assert.deepEqual(T.fieldsInTemplate(null), [])
})

test('label field: settings first, then Esri order, names matched without case', () => {
  const fields = ['OBJECTID', 'GlobalID', 'AssetID', 'FacilityID', 'Name']
  const base = { fields, objectIdField: 'OBJECTID' }
  assert.equal(T.chooseLabelField({ ...base, configured: 'assetid', popupTitle: '{Name}' }), 'AssetID')
  // Set field missing from the layer: popup title, then labeling, then display field, then the object id.
  assert.equal(T.chooseLabelField({ ...base, configured: 'nope', popupTitle: '{name}', labelExpressions: ['$feature.FacilityID'], displayField: 'AssetID' }), 'Name')
  assert.equal(T.chooseLabelField({ ...base, configured: 'nope', labelExpressions: [null, '$feature.facilityid'], displayField: 'AssetID' }), 'FacilityID')
  assert.equal(T.chooseLabelField({ ...base, configured: '', displayField: 'assetid' }), 'AssetID')
  assert.equal(T.chooseLabelField({ ...base, configured: '', displayField: 'Gone' }), 'OBJECTID')
})
