const { test } = require('node:test')
const assert = require('node:assert/strict')
const { loadTs } = require('./load-ts.cjs')
const { buildHelpSections } = loadTs('src/runtime/helpSections.ts')
const messages = loadTs('src/runtime/translations/default.ts').default
const labels = {
  types: 'Trace types', starts: 'Starting points', add: 'Add point', run: 'Run', results: 'Results',
  reset: 'Reset', isolation: 'Valves to close', connected: 'Connected',
  connectedValves: 'Connected up to valves', copy: 'Copy list', clear: 'Clear results'
}
const t = (key, values = {}) => {
  assert.equal(typeof messages[key], 'string', `Missing translation: ${key}`)
  return messages[key].replace(/\{(\w+)\}/g, (match, name) => values[name] === undefined ? match : values[name])
}
const flags = ['isolation', 'connected', 'copy', 'hasSource']
function features(on) { return { ...Object.fromEntries(flags.map(k => [k, on])), labels } }
function checkGuide(f) {
  const sections = buildHelpSections(t, f)
  assert.equal(new Set(sections.map(s => s.key)).size, sections.length)
  assert.equal(new Set(sections.map(s => s.icon)).size, sections.length)
  assert.deepEqual(sections.filter(s => s.ordered).map(s => s.key), ['start'])
  assert.equal(sections[0].key, 'start')
  const text = sections.map(s => [s.title, s.intro || '', ...s.body].join(' ')).join(' ')
  assert.doesNotMatch(text, /\{\w+\}|[–—]|\b(?:instance|session|persist|sync|toggle|modal)\b/i)
  assert.ok(sections.find(s => s.key === 'result').body.includes(messages.helpResultConditional))
  assert.equal(sections.find(s => s.key === 'trouble').body.at(-1), messages.helpTroubleContact)
  assert.equal(sections.some(s => s.key === 'types'), f.isolation || f.connected)
  if (!f.copy) assert.ok(!text.includes(labels.copy))
  if (!f.connected) assert.ok(!text.includes(labels.connectedValves))
  if (!f.isolation) assert.ok(!text.includes(labels.isolation))
  for (const name of [labels.types, labels.starts, labels.add, labels.run]) assert.ok(text.includes(name), name)
}
test('help works with all features on', () => checkGuide(features(true)))
test('help works with all optional features off', () => checkGuide(features(false)))
for (const flag of flags) test(`help works with only ${flag} enabled`, () => checkGuide({ ...features(false), [flag]: true }))
test('custom button labels reach the help guide', () => {
  const f = features(true)
  f.labels = { ...labels, copy: 'Copy valves', add: 'Place a flag' }
  const text = JSON.stringify(buildHelpSections(t, f))
  assert.match(text, /Copy valves/)
  assert.match(text, /Place a flag/)
})
test('every shared help key exists with the shared wording', () => {
  assert.equal(messages.helpTitle, 'Help')
  assert.equal(messages.firstRunTitle, 'New here?')
  assert.equal(messages.firstRunHelpLink, 'Open the guide.')
  for (const k of ['close', 'helpIntro', 'helpSearchPlaceholder', 'helpNoMatches', 'helpAnd', 'firstRunBody', 'firstRunDismiss']) {
    assert.equal(typeof messages[k], 'string', k)
  }
})
test('no user-facing string uses a long dash', () => {
  const setting = loadTs('src/setting/translations/default.ts').default
  for (const [k, v] of [...Object.entries(messages), ...Object.entries(setting)]) assert.doesNotMatch(v, /[–—]/, k)
})
