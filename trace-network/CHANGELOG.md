# Changelog

Newest first. Every release bumps `manifest.json` and `package.json` together.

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
