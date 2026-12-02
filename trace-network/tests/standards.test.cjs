const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ts = require('typescript')
const { root } = require('./load-ts.cjs')
const preserved = require('./preserved-files.json')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
/* Shared files are copied from the masters and never edited here. Line endings are
   ignored so a git autocrlf checkout does not fail the check. */
for (const [file, expected] of Object.entries(preserved)) {
  test(`shared file is unchanged: ${file}`, () => {
    const hash = crypto.createHash('sha256').update(read(file).replace(/\r\n/g, '\n')).digest('hex')
    assert.equal(hash, expected)
  })
}
const escapeRegExp = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')

test('manifest, package and both npm lock version fields agree', () => {
  const json = file => JSON.parse(read(file))
  const manifest = json('manifest.json'), pkg = json('package.json'), lock = json('package-lock.json')
  assert.equal(manifest.version, pkg.version)
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages[''].version, pkg.version)
  assert.equal(manifest.name, pkg.name)
  assert.equal(manifest.exbVersion, '1.21.0')
  assert.deepEqual(manifest.dependency, ['jimu-arcgis'])
  assert.equal(manifest.author, 'Brian McLeer')
  assert.equal(pkg.author, 'Brian McLeer')
  assert.equal(pkg.license, 'Apache-2.0')
  assert.deepEqual(pkg.dependencies, {})
  assert.ok(['exb-widget', 'experience-builder', 'exb'].every(k => pkg.keywords.includes(k)))
  assert.match(read('CHANGELOG.md'), new RegExp(`## ${escapeRegExp(pkg.version)} `))
  assert.match(read('src/runtime/widget.tsx'), new RegExp(`^// VERSION: ${escapeRegExp(pkg.version)} `))
})
test('Emotion JSX compiler settings remain automatic, not classic', () => {
  const config = ts.parseConfigFileTextToJson('tsconfig.json', read('tsconfig.json')).config
  assert.equal(config.compilerOptions.jsx, 'react-jsx')
  assert.equal(config.compilerOptions.jsxImportSource, '@emotion/react')
  assert.equal(config.compilerOptions.noEmit, true)
  assert.equal(config.compilerOptions.paths, undefined)
  assert.deepEqual(config.files, ['src/vendor-shims.d.ts', 'src/exb-editor-shims.d.ts'])
})
test('trace logic stays free of imports and of the browser', () => {
  const source = read('src/runtime/trace.ts')
  assert.doesNotMatch(source, /^\s*import\s/m)
  assert.doesNotMatch(source, /\brequire\s*\(|\beval\s*\(|new\s+Function\b|\bwindow\b|\bdocument\b/)
})
test('settings imports no Maps SDK module and uses the shared tokens', () => {
  const source = read('src/setting/setting.tsx')
  assert.doesNotMatch(source, /from ['"](?:esri\/|@arcgis\/)/)
  assert.doesNotMatch(source, /loadArcGISJSAPIModules?/)
  assert.match(source, /const tokens = useTokens\(\)/)
})
test('no source file uses a dynamic import or a Maps SDK package import', () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
  for (const file of walk(path.join(root, 'src')).filter(f => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'))) {
    const source = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(source, /\bimport\s*\(/, file)
    assert.doesNotMatch(source, /from ['"]@arcgis\/core/, file)
  }
})
test('runtime follows the shared widget pattern', () => {
  const source = read('src/runtime/widget.tsx')
  assert.match(source, /role="status" aria-live="polite" aria-atomic="true"/)
  assert.match(source, /beacon\.init\(props\)/)
  assert.match(source, /beaconRef\.current\?\.error\(/)
  assert.match(source, /`traceNetwork\.helpHintDismissed\.\$\{id\}`/)
  assert.match(source, /<HelpPopup/)
  assert.match(source, /<FirstRunHint/)
  // Results are client-side feature layers, never a GraphicsLayer.
  assert.doesNotMatch(source, /GraphicsLayer/)
  assert.match(source, /'esri\/layers\/FeatureLayer'/)
  // Same building blocks as Esri's Utility Network Trace widget.
  for (const tag of ['calcite-tab-nav', 'calcite-block', 'calcite-combobox', 'calcite-list', 'calcite-button']) assert.match(source, new RegExp('<' + tag + '\\b'), tag)
  // Maps SDK 5: no view.popup calls.
  assert.doesNotMatch(source, /view\.popup\b/)
})
test('every translation key the code asks for exists', () => {
  const { loadTs } = require('./load-ts.cjs')
  for (const part of ['runtime', 'setting']) {
    const messages = loadTs(`src/${part}/translations/default.ts`).default
    const file = part === 'runtime' ? 'src/runtime/widget.tsx' : 'src/setting/setting.tsx'
    const keys = [...read(file).matchAll(/\bt\('([A-Za-z0-9_]+)'/g)].map(m => m[1])
    assert.ok(keys.length > 10, file)
    for (const k of keys) assert.equal(typeof messages[k], 'string', `${part}: ${k}`)
  }
  const runtime = loadTs('src/runtime/translations/default.ts').default
  const helpKeys = [...read('src/runtime/helpSections.ts').matchAll(/\bt\('([A-Za-z0-9_]+)'/g)].map(m => m[1])
  for (const k of helpKeys) assert.equal(typeof runtime[k], 'string', `help: ${k}`)
  assert.equal(JSON.parse(read('manifest.json')).i18nMessages._widgetLabel, runtime._widgetLabel)
})
test('ignore files keep the Cowork working folder out of releases', () => {
  for (const f of ['.gitignore', '.npmignore']) assert.match(read(f), /^Claude outputs\/$/m, f)
  assert.match(read('LICENSE'), /Copyright 2026 City of Grand Junction, CO\s*$/m)
})
test('all TypeScript and TSX source files transpile with automatic Emotion JSX', () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
  for (const file of walk(path.join(root, 'src')).filter(f => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'))) {
    const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file, reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, jsxImportSource: '@emotion/react', module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext }
    })
    assert.equal((result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0, file)
    if (file.endsWith('.tsx')) assert.match(result.outputText, /@emotion\/react\/jsx-runtime/, file)
  }
})
