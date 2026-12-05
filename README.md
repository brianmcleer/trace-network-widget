# Trace Network widget

[![License](https://img.shields.io/github/license/brianmcleer/trace-network-widget)](LICENSE) [![Release](https://img.shields.io/github/v/release/brianmcleer/trace-network-widget?display_name=tag)](https://github.com/brianmcleer/trace-network-widget/releases) [![Issues](https://img.shields.io/github/issues/brianmcleer/trace-network-widget)](https://github.com/brianmcleer/trace-network-widget/issues)

ArcGIS Experience Builder custom widget that runs traces on an ArcGIS
**trace network** from a web app.

Experience Builder's own Utility Network Trace widget only reads utility
networks. A trace network has no web trace tool, so this widget calls the
service's `TraceNetworkServer/trace` endpoint itself.

**Author:** Brian McLeer, City of Grand Junction GIS Division.

## Features

- Same layout as Esri's Utility Network Trace widget, built from the same
  Calcite components: an Inputs tab with Trace types, Starting points and
  Barriers, a Run button, and a Results tab with one block per trace.
- **Valves to close.** Lists the valves that shut off the starting points and
  colors the pipes that lose water. Works on pressurized systems where water
  can come from more than one side.
- **Connected** and **Connected up to valves.** Everything joined to the
  starting points, or only up to the nearest valves. Good for finding gaps in
  the data.
- Several starting points and barriers. Click a valve to pick the valve,
  anywhere else on a pipe to pick the pipe.
- Valve list with zoom on click and a Copy list button.
- Notes when the network has edits waiting for validation, when no pump
  reaches the starting points, and when a pump sits inside the section.
- Results are client-side layers. Nothing is written to the service.
- Built-in help guide, screen reader status messages, theme aware.

## Requirements

- ArcGIS Experience Builder 1.22 (Developer Edition) or the matching
  ArcGIS Enterprise release.
- A trace network published to ArcGIS Enterprise in one feature service
  with all of its layers, branch versioned, topology enabled.

**Esri Community post:**
https://community.esri.com/en/discussion/1722637/trace-network-widget-for-experience-builder

**Questions, bugs, ideas:** open an issue at
https://github.com/brianmcleer/trace-network-widget/issues

## Repo layout

```
trace-network-widget/
├── README.md            <- this file (GitHub landing page)
├── LICENSE              <- Apache-2.0
├── .gitignore
├── publish.ps1          <- automation script (see below)
└── trace-network/       <- the actual widget (drops into your-extensions/widgets)
    ├── package.json
    ├── package-lock.json
    ├── manifest.json
    ├── config.json
    ├── icon.svg
    ├── README.md        <- install + usage guide that travels with the widget
    ├── CHANGELOG.md
    ├── LICENSE
    ├── .gitignore
    ├── .npmignore
    ├── tests/           <- repo only, not in the release zip
    └── src/
        ├── config.ts
        ├── runtime/
        │   ├── widget.tsx
        │   ├── trace.ts         <- trace requests and shutoff logic, no esri imports
        │   ├── helpSections.ts
        │   ├── theme.ts
        │   └── components/HelpPopup.tsx
        ├── setting/
        │   └── setting.tsx
        └── shared/
            └── beacon.ts        <- anonymous usage telemetry
```

## Install (end-users)

Grab the latest `trace-network.zip` from the
[Releases](../../releases) page, extract it, and drop the `trace-network/`
folder into your EB install at `client/your-extensions/widgets/trace-network/`.
`manifest.json` must sit directly in that folder, not one level deeper.
Then run `pnpm install` in the `client` folder and restart.

Full install steps, settings and troubleshooting are in
[`trace-network/README.md`](trace-network/README.md).

### The release zip and the editor shims

The zip is the widget only. The Visual Studio type shims in the repo (`trace-network/src/exb-editor-shims.d.ts`, `trace-network/src/vendor-shims.d.ts`) are left out on purpose: their ambient `declare module` blocks are not file-scoped and would rewrite the react, jimu and esri types for every other widget in your `your-extensions` folder.

If you clone the repository instead of using the zip, delete those two files before building; nothing else depends on them. The `tests` folder is also repo only, since the tests check the shim files; clone the repo to run them.

## Publishing updates (Brian)

`publish.ps1` copies the latest widget files from the EB folder into this
repo's `trace-network/` subfolder, commits, and pushes to GitHub. With
`-Release` it also cuts a tagged release with a downloadable zip.

```
# Normal code update
powershell -ExecutionPolicy Bypass -File .\publish.ps1

# Code update plus a new release
powershell -ExecutionPolicy Bypass -File .\publish.ps1 -Release v1.1.1
```

First run creates the GitHub repo with the `gh` CLI. Later runs just push.
The script reads from
`C:\arcgis-experience-builder-1.22\client\your-extensions\widgets\trace-network`.
Edit the three variables at the top of `publish.ps1` if any of that changes.

## Version compatibility

Built and tested on Experience Builder Developer Edition 1.22 (ArcGIS Maps SDK for JavaScript 5.2.0).

<!-- exb-i18n:languages -->
## Languages

The widget follows the Experience Builder app language: the ArcGIS profile language, the browser, `?locale=xx` in the URL, or the Language Switcher widget. Interface text lives in `src/runtime/translations/default.ts` (and `src/setting/translations/default.ts` for the settings panel), with language files for all 39 Experience Builder locales made by [exb-i18n-kit](https://github.com/brianmcleer/exb-i18n-kit).

- Esri's own Experience Builder translations are used first, so shared words match the out-of-the-box widgets.
- Other strings come from the kit's shared translation memory. Machine translations are marked for review.
- Anything not translated yet shows in English.
- Coverage per language: `trace-network/i18n/STATUS.md`.
- To fix a translation for every widget that uses it, open a pull request on `memory/<locale>.json` in exb-i18n-kit.

## License

Apache-2.0. See [LICENSE](LICENSE).
