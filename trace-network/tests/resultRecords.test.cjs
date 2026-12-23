/* Trace results as data: what each record holds, and that the feature is off unless turned on. */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs, root } = require('./load-ts.cjs')
const R = loadTs('src/runtime/resultRecords.ts')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')

const names = {
  role: { dry: 'Out of water', connected: 'Connected', close: 'Valve to close', valve: 'Valve' },
  kind: { isolation: 'Valves to close', connected: 'Connected', connectedValves: 'Connected up to valves' }
}
const line = (label, role) => ({ feat: { id: label, label, geometry: { type: 'polyline', paths: [[[0, 0], [1, 1]]] } }, role })
const point = (label, role) => ({ feat: { id: label, label, geometry: { type: 'point', x: 1, y: 2 } }, role })

test('off unless the setting is exactly true', () => {
  for (const c of [undefined, null, {}, { publishResultsAsData: false }, { publishResultsAsData: 'true' }, { publishResultsAsData: 1 }]) {
    assert.equal(R.resultsAsDataEnabled(c), false)
  }
  assert.equal(R.resultsAsDataEnabled({ publishResultsAsData: true }), true)
})

test('the default config leaves it off', () => {
  assert.equal(JSON.parse(read('config.json')).publishResultsAsData, undefined)
  assert.doesNotMatch(read('src/config.ts').split('export const DEFAULTS')[1], /publishResultsAsData/)
})

test('data source ids and geometry types per kind', () => {
  assert.deepEqual(R.RESULT_KINDS, ['line', 'point'])
  assert.equal(R.outputDataSourceId('widget_7', 'line'), 'widget_7-trace-pipes')
  assert.equal(R.outputDataSourceId('widget_7', 'point'), 'widget_7-trace-valves')
  assert.equal(R.esriGeometryType('line'), 'esriGeometryPolyline')
  assert.equal(R.esriGeometryType('point'), 'esriGeometryPoint')
  assert.equal(R.sdkGeometryType('line'), 'polyline')
  assert.equal(R.sdkGeometryType('point'), 'point')
})

test('a shut off trace becomes pipe rows and valve rows', () => {
  const rows = R.buildResultRows([{ kind: 'isolation', lineFeats: [line('P-1', 'dry'), line('P-2', 'dry')], pointFeats: [point('V-9', 'close')] }], names)
  assert.equal(rows.line.length, 2)
  assert.equal(rows.point.length, 1)
  assert.deepEqual(rows.line[1].attributes, { OBJECTID: 2, AssetName: 'P-2', Result: 'Out of water', TraceType: 'Valves to close', ResultCode: 'dry' })
  assert.deepEqual(rows.point[0].attributes, { OBJECTID: 1, AssetName: 'V-9', Result: 'Valve to close', TraceType: 'Valves to close', ResultCode: 'close' })
  assert.equal(rows.point[0].geometry.x, 1)
  assert.deepEqual(Object.keys(rows.line[0].attributes), R.RECORD_FIELDS)
})

test('two trace types keep counting object ids and keep their own trace type', () => {
  const rows = R.buildResultRows([
    { kind: 'isolation', lineFeats: [line('P-1', 'dry')], pointFeats: [point('V-1', 'close')] },
    { kind: 'connectedValves', lineFeats: [line('P-1', 'connected')], pointFeats: [point('V-2', 'valve')] }
  ], names)
  assert.deepEqual(rows.line.map(r => r.attributes.OBJECTID), [1, 2])
  assert.deepEqual(rows.line.map(r => r.attributes.TraceType), ['Valves to close', 'Connected up to valves'])
  assert.deepEqual(rows.point.map(r => r.attributes.Result), ['Valve to close', 'Valve'])
})

test('features with no shape are left out, odd input gives empty lists', () => {
  const rows = R.buildResultRows([{ kind: 'connected', lineFeats: [{ feat: { label: 'x' }, role: 'connected' }, null, line('P-3', 'connected')], pointFeats: undefined }], names)
  assert.equal(rows.line.length, 1)
  assert.equal(rows.line[0].attributes.OBJECTID, 1)
  for (const bad of [undefined, null, [], [null], [{}]]) assert.deepEqual(R.buildResultRows(bad, names), { line: [], point: [] })
})

test('unknown roles and missing names fall back to the code, long names are cut', () => {
  const rows = R.buildResultRows([{ kind: 'other', lineFeats: [line('L'.repeat(400), 'odd')], pointFeats: [] }], undefined)
  assert.equal(rows.line[0].attributes.Result, 'odd')
  assert.equal(rows.line[0].attributes.TraceType, 'other')
  assert.equal(rows.line[0].attributes.AssetName.length, 255)
})

test('record logic stays free of imports and of the browser', () => {
  const source = read('src/runtime/resultRecords.ts')
  assert.doesNotMatch(source, /^\s*import\s/m)
  assert.doesNotMatch(source, /\brequire\s*\(|\bwindow\b|\bdocument\b/)
})

test('the widget publishes only when the setting is on, and empties the data on Clear and on a map change', () => {
  const w = read('src/runtime/widget.tsx')
  assert.match(w, /if \(!cfg\.resultsAsData\) return/)
  assert.match(w, /drawResults\(mods, out\)\n\s+void publishResults\(out\)/)
  assert.match(w, /setResults\(\[\]\)\n\s+void publishResults\(\[\]\)/)
  assert.match(w, /setResults\(\[\]\)\n\s+void publishRef\.current\(\[\]\)/)
})

test('settings create the data sources with the switch and remove them without it', () => {
  const s = read('src/setting/setting.tsx')
  assert.match(s, /set\('publishResultsAsData', on\) \}, on \? resultOutputDataSources\(\) : \[\]\)/)
  assert.match(s, /checked=\{resultsAsDataEnabled\(config\)\}/)
  assert.match(s, /isOutputFromWidget: true/)
})

test('the help line shows only with the setting on', () => {
  const { buildHelpSections } = loadTs('src/runtime/helpSections.ts')
  const labels = { types: 'a', starts: 'b', add: 'c', run: 'd', results: 'e', reset: 'f', isolation: 'g', connected: 'h', connectedValves: 'i', copy: 'j', clear: 'k' }
  const t = k => k
  const keys = on => buildHelpSections(t, { isolation: true, connected: true, copy: true, hasSource: true, resultsAsData: on, labels }).find(s => s.key === 'result').body
  assert.ok(keys(true).includes('helpResultData'))
  assert.ok(!keys(false).includes('helpResultData'))
  assert.ok(!keys(undefined).includes('helpResultData'))
})
