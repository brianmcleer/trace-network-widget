# Esri's developer guidance, and how Trace Network meets it

Esri publishes guidance for building with the ArcGIS Maps SDK for JavaScript, Calcite and ArcGIS
authentication as a set of developer agent skills
([Esri/esri-developer-agent-skills](https://github.com/Esri/esri-developer-agent-skills)). This page
goes down that guidance and says what the Trace Network widget does about each point. "Checked"
means it was read in the source or covered by a test; "in an app" means it was seen working in a
running Experience Builder app.

Checked on Experience Builder 1.22 (ArcGIS Maps SDK for JavaScript 5.2.0, Calcite 5.2.0), widget
version 1.1.1.

## ArcGIS Maps SDK for JavaScript

| Esri's guidance | What the widget does | How it was checked |
| --- | --- | --- |
| Use components, not the deprecated Core API widgets | Uses no `esri/widgets`. The panel is built from Calcite components, the same ones Esri's Utility Network Trace widget uses. | Checked; test in `tests/standards.test.cjs` |
| Pass an `AbortSignal`, and cancel old work before starting new work | Layer loads and queries, every trace request and every map zoom carry a signal. A new run, a map change or closing the widget cancels work still running. A cancelled request is not shown as an error. | Checked; tests in `tests/standards.test.cjs` and `tests/trace.test.cjs` |
| `createQuery()` already carries the layer's `definitionExpression` | Network reads start from `layer.createQuery()`. | Checked; test in `tests/standards.test.cjs` |
| Build `where` clauses safely | No value from a person ever enters a query. The only `where` clause is `1=1`; traces are sent as JSON built from global ids the service returned. | Checked |
| Query by a field's name and show its alias | Queries use field names. Lists show the value of the label field. | Checked |
| Decide the display field, do not assume one: popup title, then the table's first column, then a labeling field, then `displayField`, then the object id | The label field set in the settings wins. When a layer does not have it, the widget follows Esri's order (popup title field, labeling field, display field, object id). The layer is read straight from the service, so there is no attribute table template. | Tests in `tests/trace.test.cjs` |
| A layer saved not visible still queries | The widget reads the network from the service, not from the map's layers, so a layer turned off in the map does not matter. | Checked |
| Popups: go through the map component and restore the prior state | While points are being picked, the map's popup is turned off through `mapComponent.popupDisabled` (`view.popupEnabled` only when there is no map component) and put back the way it was afterwards. | Checked; test in `tests/standards.test.cjs` |
| Import from modules, not the deprecated `__esri` types | Modules are loaded through Experience Builder's loader; no `__esri` types in the widget's code. | Checked |
| No deprecated view or layer properties (`view.popup`, `highlightOptions`, Accessor `.watch()`, `esri/geometry/projection`, `geometryEngine`, `view.ui`, breakpoints) | None used. Results are drawn as client-side feature layers. | Checked; test in `tests/standards.test.cjs` |
| Localization | Every interface string, error text and map layer title comes from the translation files, in 39 languages. | Checked; test in `tests/standards.test.cjs` |
| Accessibility: keyboard, focus, assistive technology, reduced motion | Every control has a name; status changes are announced; the Inputs and Results tabs follow the keyboard. The widget has no animations of its own; Calcite handles reduced motion. | Checked |

## Authentication

| Esri's guidance | What the widget does |
| --- | --- |
| Never put app secrets in browser code | The widget saves no key or secret. Its settings hold a service address, layer numbers and a version name. |
| Use the signed-in person's identity when access must reflect it | Traces and layer reads run as the person signed in to the app, so they see only what the portal lets them see. |
| Keep tokens out of addresses | Trace requests and the dirty-area check are POST requests, so the token goes in the form body. The settings "Read layers" button sends the builder's token in a POST body too. |
| Do not make protected content public as a workaround | The widget changes no sharing and writes nothing to the service. |

## Calcite Design System

The panel copies the layout of Esri's Utility Network Trace widget with the same Calcite
components (`calcite-tab-nav`, `calcite-block`, `calcite-combobox`, `calcite-list`,
`calcite-button`). The settings use Experience Builder's own components (`jimu-ui`).

## Not checked here

- The fixes for 1.1.1 were checked in the source and by tests, not yet in a running app. Before
  release, check in a browser that the Inputs and Results tabs switch with Enter, Space and the
  arrow keys, and that the map popup stays off while points are being added and comes back after.
- Right-to-left layout (Arabic, Hebrew) has not been tested.
