import type { ImmutableObject } from 'jimu-core'

export interface Config {
  /** Feature service that holds the trace network, ending in /FeatureServer. */
  serviceUrl: string
  /** Version the trace runs against. Branch versioned data uses sde.DEFAULT. */
  gdbVersion: string
  /** Layer number of the lines (pipes). */
  lineLayerId: number
  /** Layer number of the valves. */
  valveLayerId: number
  /** Layer number of the water sources (pumps). -1 for none. */
  sourceLayerId: number
  /** Other point layers in the network (fittings). Only used to count results. */
  otherLayerIds: number[]
  /** Field shown in lists, the asset id. */
  labelField: string
  /** Show the "Valves to close" trace. */
  enableShutoff: boolean
  /** Show the "Connected pipes" trace. */
  enableConnected: boolean
  /** Show the Copy list button. */
  enableCopy: boolean
  /** Show the help button and the first-run hint. */
  showHelp: boolean
  /** true publishes the last trace as two output data sources (pipes, valves). Off unless set. */
  publishResultsAsData?: boolean
  /** false turns usage telemetry off for this app (see src/shared/beacon.ts). */
  telemetry?: boolean
}

export type IMConfig = ImmutableObject<Config>

export const DEFAULTS: Config = {
  serviceUrl: '',
  gdbVersion: 'sde.DEFAULT',
  lineLayerId: 3,
  valveLayerId: 1,
  sourceLayerId: 0,
  otherLayerIds: [2],
  labelField: 'assetid',
  enableShutoff: true,
  enableConnected: true,
  enableCopy: true,
  showHelp: true
}
