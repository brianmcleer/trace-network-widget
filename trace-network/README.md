# Trace Network widget (Experience Builder 1.22)

Runs traces on an ArcGIS **trace network** from an Experience Builder app.

Experience Builder ships a Utility Network Trace widget, but it only reads
utility networks. A trace network (the simpler network model, used for
things like irrigation, storm, rail or streams) has no web trace tool. This
widget fills that gap by calling the service's own
`TraceNetworkServer/trace` endpoint.

The panel copies the layout of Esri's Utility Network Trace widget, built
from the same Calcite components, so anyone who knows one knows the other:

- **Inputs tab.** Trace types (pick one or more), Starting points and
  Barriers, each with an **Add point** button, then a round **Run** button.
  Clicking right on a valve picks the valve; anywhere else on a pipe picks
  the pipe. Starting points show green and barriers red on the map.
- **Results tab.** One block per trace with feature counts by layer, the
  valve list (zoom on click, **Copy list**) and **Clear results**.

Trace types:

- **Valves to close.** The valves that shut off the starting points and the
  pipes that lose water. Built for pressurized systems, where water can
  arrive from more than one side and there is no fixed flow direction.
- **Connected.** Everything joined to the starting points. Handy for finding
  gaps in the data.
- **Connected up to valves.** The same, stopping at the nearest valves.

Author: Brian McLeer, City of Grand Junction GIS Division.

## What the service needs

- A trace network published to ArcGIS Enterprise 11.x or later (built and
  tested on 12.1 with ArcGIS Pro 3.7). The data must be branch versioned.
- One feature service that holds the trace network layer **and** every
  layer in it. The service address ends in `/FeatureServer`.
- Network topology enabled. Validate after edits. The widget warns when
  edited areas are still waiting for validation.
- Users need to be signed in with access to the service.

## Folder layout

```
trace-network/
├── manifest.json
├── config.json
├── icon.svg
├── package.json
├── package-lock.json
├── pnpm-lock.yaml
├── tsconfig.json
├── README.md
├── CHANGELOG.md
├── LICENSE
├── .gitignore
├── .npmignore
├── tests/
│   ├── load-ts.cjs
│   ├── trace.test.cjs
│   ├── help.test.cjs
│   ├── resultRecords.test.cjs
│   ├── standards.test.cjs
│   └── preserved-files.json
└── src/
    ├── config.ts
    ├── exb-editor-shims.d.ts      <- Visual Studio only, shared master copy
    ├── vendor-shims.d.ts          <- Visual Studio only, this widget's additions
    ├── shared/
    │   └── beacon.ts              <- usage telemetry, shared master copy
    ├── runtime/
    │   ├── widget.tsx
    │   ├── trace.ts               <- trace request and shutoff logic, no SDK imports
    │   ├── resultRecords.ts       <- trace results as data: what each record holds
    │   ├── helpSections.ts
    │   ├── theme.ts               <- shared master copy
    │   ├── components/
    │   │   ├── HelpPopup.tsx      <- shared master copy
    │   │   └── FirstRunHint.tsx   <- shared master copy
    │   └── translations/default.ts
    └── setting/
        ├── setting.tsx
        └── translations/default.ts
```

## Install

1. Drop the `trace-network/` folder directly into your Experience Builder
   install at:
   ```
   client/your-extensions/widgets/trace-network/
   ```
   The `manifest.json` must sit directly inside that path, **not** nested a
   second level deep like `widgets/trace-network/trace-network/manifest.json`.
2. The widget has no dependencies of its own. Nothing to install.
3. Restart the client build (`npm start` in the `client` folder).
4. In the builder the widget appears under "Custom" as **Trace Network**.

### The release zip and the editor shims

The zip is the widget only. The Visual Studio type shims in the repo (`trace-network/src/exb-editor-shims.d.ts`, `trace-network/src/vendor-shims.d.ts`) are left out on purpose: their ambient `declare module` blocks are not file-scoped and would rewrite the react, jimu and esri types for every other widget in your `your-extensions` folder.

If you clone the repository instead of using the zip, delete those two files before building; nothing else depends on them.

## Settings

| Setting | What it does |
|---|---|
| Map | The map the trace draws on. Add the network layers to this map so users can see what they click. |
| Feature service address | The service that holds the trace network, ending in `/FeatureServer`. |
| Read layers | Reads the service and fills in the layer numbers from the layer names. Check them. |
| Version | The version the trace runs against. Branch versioned data uses `sde.DEFAULT`. |
| Pipe layer number | The line layer users click. |
| Valve layer number | The points that can stop water. |
| Pump or source layer number | Where water enters. Use `-1` for none. |
| Other point layers | Fittings and the like. Only used to count results. |
| Name field | The field shown in the valve list, usually an asset ID. |
| Tools | Turn each trace, the Copy list button, the help guide and telemetry on or off. |
| Trace results as data | Off by default. Adds two data sources to the app, the pipes and the valves from the last trace, for tables, lists, charts and data actions. |

## How "Valves to close" works

A pressurized system has no fixed flow direction, so an upstream trace does
not answer the question. The widget runs up to three Connected traces:

1. From the starting points, with every valve and every user barrier as a barrier. This finds the
   section and the valves around it.
2. From the pumps, with no barriers. This is everything that has water now.
3. From the pumps, with the section's valves and the user barriers as barriers. This is
   everything that still has water after the shutoff.

A valve around the section makes the list only when trace 3 still reaches
it. Pipes in trace 2 but not in trace 3 are the ones that lose water. That
can reach past the picked pipe when a dead end hangs off it.

Special cases the panel calls out:

- No pump reaches the pipe in the map data. The list then holds every valve
  around the pipe and a note says so.
- A pump sits inside the section. The note says to turn the pump off too.
- No valve sits between the pipe and the pump.

The result is only as good as the network data. A valve that is not snapped
to its pipe is not in the network and will not be found.

## How results are drawn

Results are client-side feature layers added to the map (pipes, valves,
and the starting points and barriers), replaced on every trace and removed by **Clear**. They are hidden
from layer lists. Nothing is written to the service.

| Color | Meaning |
|---|---|
| Green dot | Starting point |
| Red X | Barrier |
| Orange line | Out of water (Valves to close) |
| Green line | Connected (Connected traces) |
| Red point | Valve to close |
| Purple point | Valve found (Connected traces) |

## Trace results as data

Off by default. With **Trace results as data** on in the settings, the widget also
publishes the last trace as two Experience Builder output data sources:

| Data source | Holds |
|---|---|
| Trace Network (pipes) | The pipes the trace found, as lines |
| Trace Network (valves) | The valves the trace found, as points |

Each record has `AssetName`, `Result` (Out of water, Connected, Valve to close, Valve),
`TraceType` and `ResultCode` (`dry`, `connected`, `close`, `valve`; the same in every language,
so use it for filters). Point a Table, List or Chart at them like any other layer. Data actions
work too, for example exporting the valve list or sending the out of water pipes to a widget
that builds a mailing list.

The data is replaced on every trace and emptied by **Clear results**. After turning the
setting on, save the app so the data sources exist.

## Tests

From the widget folder, with Experience Builder's `node_modules` installed:

```
npm test
```

The tests are in the GitHub repo only, not in the release zip. Clone the repo to run them.

`trace.test.cjs` runs the shutoff logic against a small looped network.
`help.test.cjs` checks the help guide under every feature combination.
`resultRecords.test.cjs` checks the records published as data.
`standards.test.cjs` checks versions, compiler settings and that the shared
files are unchanged.

## Usage telemetry

This widget records anonymous usage counts and errors so the GIS Division can see which widgets and versions are in use and which errors users hit. It records the app id and title, widget name and version, the action name, a truncated error message, the site host name and browser family. It never records usernames, coordinates, addresses, attribute values or URLs with query strings. Where the data goes: on page load the widget asks the app's portal for a public item tagged `exb-beacon-sink` and posts to that table. If your portal has no such item, nothing is sent anywhere. To turn it off for an app, set `"telemetry": false` in the widget's config (or use the switch in settings), or users can enable Do Not Track in their browser. The shared module is `src/shared/beacon.ts`.

## Troubleshooting

### `trace-network is duplicated` on `npm start`

Experience Builder is seeing two copies of the widget. Check for a nested
folder (`widgets/trace-network/trace-network/manifest.json`), a leftover
copy under another folder name, or an extracted zip left beside the widget.
Keep one copy, then restart the client.

### The trace does not finish

- Open `<service>/TraceNetworkServer` in a browser while signed in. If it
  does not answer, the service has no trace network capability.
- The network topology must be enabled.
- The Version setting must match the default version name of the data.

### "Nothing found there"

Zoom in and click on the line or valve itself. The click has to land within
about 14 screen pixels of a feature.

### A valve is missing from the list

It is probably not snapped to the pipe in the data, so it is not part of
the network. Run Connected up to valves to see where the trace runs through.

## Feedback

Questions, bugs and ideas: https://github.com/brianmcleer/trace-network-widget/issues

## License

Apache-2.0. See `LICENSE`.
