# Changelog

Newest first. Every release bumps `manifest.json` and `package.json` together.

## 1.2.0 (2026-12-23)

- Added: Trace results as data, off by default. Turn on "Trace results as data" in the widget settings and the app gets two data sources, one for the pipes and one for the valves from the last trace. A Table, List or Chart can show them, and data actions such as export work on them. Each record has the asset name, the result (Out of water, Connected, Valve to close, Valve), the trace type and a result code that stays the same in every language.
- The data is replaced on every trace and emptied by "Clear results" and when the map changes. The map layers are drawn as before.
- Apps with the setting off are unchanged: no data sources are added and nothing is published.
- Help guide: one new line under "Reading the result", shown only when the setting is on.
- Tests: `resultRecords.test.cjs` added (11 tests).
- Seen in a running app (EB 1.22, Chrome): the switch in settings added both data sources, other setting changes kept them, and the widget started them empty. Not yet seen with a real trace: the test app had no trace network service set.

## 1.1.1 (2026-12-04)

Esri check for Experience Builder 1.22 (ArcGIS Maps SDK for JavaScript 5.2.0, Calcite 5.2.0).

- Fixed: the settings "Read layers" button sent the sign-in token in the address. It now goes in a POST form body. The dirty-area check also uses POST.
- Fixed: Inputs and Results tabs did not switch from the keyboard (Enter, Space, arrow keys). They now follow Calcite's tab change event.
- Fixed: layer reads, trace requests and map zooms can be cancelled. A new run, a map change or closing the widget cancels work still running, and a cancelled request no longer shows as an error.
- Changed: the map's popup is turned off through the map component while starting points or barriers are being picked, and put back the way it was after.
- Changed: when the label field in the settings is not in a layer, the list label follows Esri's order: popup title field, labeling field, display field, then the object id.
- Changed: layer reads start from `layer.createQuery()` so a definition expression on the layer is kept.
- Changed: "no GlobalID field" and "trace returned no result" errors come from the translation files, translated into all 39 languages.
- Changed: the settings "Read layers" request is cancelled when another starts or the settings panel closes.
- Changed: the label field hint in the settings describes the new fallback order.
- Translations: Bosnian finished (was 15%). Croatian "valves" no longer reads as "currencies", Serbian "č" no longer shows as "è", and English leftovers in Arabic, Spanish, Estonian, French, Hebrew, Croatian, Indonesian, Dutch, Norwegian, Serbian, Swedish, Turkish and Vietnamese are translated.
- Docs: added `docs/esri-guidance.md`, Esri's developer guidance and how the widget meets it.
- Tests: Esri check tests added; the version test now expects Experience Builder 1.22.0.

## 1.1.0 (2026-12-02)

- Changed: the panel now copies the layout of Esri's Utility Network Trace widget, built from the same Calcite components. An Inputs tab has Trace types, Starting points and Barriers blocks and a round Run button. A Results tab has one block per trace with feature counts by layer, the valve list and a Clear results button.
- Added: more than one trace type at a time. Valves to close, Connected, and Connected up to valves.
- Added: several starting points and barriers. Clicking on a valve picks the valve, anywhere else on a pipe picks the pipe. Starting points show green and barriers show red on the map, and each can be removed from its list.
- Changed: "Connected pipes" with "Stop at valves" is now the trace type "Connected up to valves".
- Changed: the help guide follows the new layout.

## 1.0.1 (2026-12-02)

- Fixed: the panel heading showed "Title" and the copy button showed "Copy". Experience Builder's own messages share some short key names (title, copy, clear, cancel) and win over the widget's, so those strings now use widget-specific keys.

## 1.0.0 (2026-12-02)

- First release. Runs Connected traces against an ArcGIS trace network through the service's `TraceNetworkServer/trace` endpoint.
- Added: "Valves to close". Pick a pipe and the widget lists the valves that shut it off and colors the pipes that lose water. Built for pressurized systems, where flow has no fixed direction.
- Added: "Connected pipes". Pick a pipe to see everything joined to it, with an option to stop at valves.
- Added: valve list with zoom on click and a Copy list button.
- Added: a note when the network has edited areas waiting for validation, when no pump reaches the picked pipe, and when a pump sits inside the section.
- Added: help guide, first-run tip, screen reader status messages and usage telemetry, all on the shared widget pattern.
- Translations: English only until the next exb-i18n-kit sync.
