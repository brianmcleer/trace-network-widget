export default {
  mapSection: 'Map',
  selectMap: 'Map the trace draws on',

  serviceSection: 'Trace network service',
  serviceUrl: 'Feature service address',
  serviceUrlHint: 'The service that holds the trace network, ending in /FeatureServer. The trace network layer and every layer in it must be in this one service.',
  serviceUrlBad: 'The address must end in /FeatureServer.',
  readLayers: 'Read layers',
  reading: 'Reading...',
  readOk: 'Layers read. Check the numbers below.',
  readNoNetwork: 'Layers read, but this service has no trace network layer. Traces will fail.',
  readFailed: 'The service could not be read. Check the address and that you are signed in to this portal. You can still type the layer numbers.',
  gdbVersion: 'Version',
  gdbVersionHint: 'Leave as sde.DEFAULT unless the data owner uses another default version name.',

  layersSection: 'Layers',
  lineLayer: 'Pipe layer number',
  valveLayer: 'Valve layer number',
  sourceLayer: 'Pump or source layer number',
  sourceLayerHint: 'Use -1 when the network has no source layer. The valve list then holds every valve around the picked pipe.',
  otherLayers: 'Other point layers',
  otherLayersHint: 'Layer numbers split by commas, for example fittings. Only used to count results.',
  labelField: 'Name field',
  labelFieldHint: 'The field shown in the valve list, usually the asset ID. If a layer does not have it, the list uses the layer\'s popup title, label or display field, then its object ID.',

  toolsSection: 'Tools',
  enableShutoff: 'Trace type: Valves to close',
  enableConnected: 'Trace types: Connected and Connected up to valves',
  enableCopy: 'Copy list button',
  showHelp: 'Help button and first-run tip',
  telemetry: 'Send anonymous usage counts',
  telemetryHint: 'Counts and errors only, to a table in this portal if one is set up. See the README.'
}
