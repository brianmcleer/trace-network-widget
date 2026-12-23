// VERSION: 1.2.0 Trace results as data switch (off by default) - 2026-12-23
/**
 * Trace Network widget settings.
 *
 * No Maps SDK imports here (WIDGETHANDOFF: nothing from esri/* under src/setting). The
 * "Read layers" button uses a plain fetch with the builder's portal token, sent as a POST
 * form field so it never sits in the address (server logs, proxies, browser history).
 */
import { React, hooks, SessionManager, DataSourceTypes, JimuFieldType, EsriFieldType } from 'jimu-core'
import { type AllWidgetSettingProps } from 'jimu-for-builder'
import { MapWidgetSelector, SettingSection, SettingRow } from 'jimu-ui/advanced/setting-components'
import { Button, TextInput, NumericInput, Switch } from 'jimu-ui'
import { type IMConfig, DEFAULTS } from '../config'
import defaultMessages from './translations/default'
import { useTokens } from '../runtime/theme'
import { cleanServiceUrl, isServiceUrl, guessLayers, parseIdList, type ServiceLayerInfo } from '../runtime/trace'
import {
  RESULT_KINDS, outputDataSourceId, esriGeometryType, resultsAsDataEnabled,
  FIELD_OBJECTID, FIELD_NAME, FIELD_RESULT, FIELD_TRACE, FIELD_CODE, type ResultKind
} from '../runtime/resultRecords'

const { useState, useCallback, useEffect, useRef } = React

type ReadState = '' | 'reading' | 'ok' | 'noNetwork' | 'failed'

export default function Setting (props: AllWidgetSettingProps<IMConfig>): React.ReactElement {
  const { id, config, onSettingChange, useMapWidgetIds, label: widgetLabel } = props
  const t = hooks.useTranslation(defaultMessages)
  const tokens = useTokens()

  const value = (key: string): any => {
    const v = (config as any)?.[key]
    return v === undefined || v === null ? (DEFAULTS as any)[key] : v
  }

  const [urlText, setUrlText] = useState<string>(String(value('serviceUrl') || ''))
  const [otherText, setOtherText] = useState<string>(parseIdList(Array.from(value('otherLayerIds') || [])).join(', '))
  const [readState, setReadState] = useState<ReadState>('')
  const [layers, setLayers] = useState<ServiceLayerInfo[]>([])
  // Cancels a "Read layers" request still running when another starts or the panel closes.
  const readAbortRef = useRef<AbortController | null>(null)
  useEffect(() => () => { try { readAbortRef.current?.abort() } catch (_e) { /* already done */ } }, [])

  const setConfig = useCallback((key: string, v: any): void => {
    onSettingChange({ id, config: (config as any).set(key, v) })
  }, [config, id, onSettingChange])

  const onMapSelected = useCallback((ids: string[]): void => {
    onSettingChange({ id, useMapWidgetIds: ids })
  }, [id, onSettingChange])

  const urlOk = isServiceUrl(urlText)

  const commitUrl = useCallback((): void => {
    const clean = cleanServiceUrl(urlText)
    setUrlText(clean)
    setConfig('serviceUrl', clean)
  }, [urlText, setConfig])

  const readLayers = useCallback(async (): Promise<void> => {
    const clean = cleanServiceUrl(urlText)
    if (!isServiceUrl(clean)) return
    try { readAbortRef.current?.abort() } catch (_e) { /* already done */ }
    const ctrl = new AbortController()
    readAbortRef.current = ctrl
    setReadState('reading')
    try {
      let token = ''
      try { token = SessionManager.getInstance().getMainSession()?.token || '' } catch (_e) { token = '' }
      const body = new URLSearchParams({ f: 'json' })
      if (token) body.set('token', token)
      // A form-encoded POST is a simple CORS request, so no preflight is needed.
      const res = await fetch(clean, { method: 'POST', body, signal: ctrl.signal })
      const json = await res.json()
      if (!json || json.error || !Array.isArray(json.layers)) throw new Error('no layers')
      const found: ServiceLayerInfo[] = json.layers.map((l: any) => ({ id: l.id, name: l.name, geometryType: l.geometryType, type: l.type }))
      const guess = guessLayers(found)
      let next: any = (config as any).set('serviceUrl', clean)
      if (guess.lineLayerId !== null) next = next.set('lineLayerId', guess.lineLayerId)
      if (guess.valveLayerId !== null) next = next.set('valveLayerId', guess.valveLayerId)
      next = next.set('sourceLayerId', guess.sourceLayerId === null ? -1 : guess.sourceLayerId)
      next = next.set('otherLayerIds', guess.otherLayerIds)
      onSettingChange({ id, config: next })
      setUrlText(clean)
      setOtherText(guess.otherLayerIds.join(', '))
      setLayers(found)
      setReadState(found.some((l: ServiceLayerInfo) => /trace network/i.test(String(l.type || ''))) ? 'ok' : 'noNetwork')
    } catch (_e) {
      if (ctrl.signal.aborted) return
      setLayers([])
      setReadState('failed')
    }
  }, [urlText, config, id, onSettingChange])

  // Trace results as data: the two output data sources exist only while the switch is on.
  const resultOutputDataSources = (): any[] => {
    const field = (name: string, alias: string, type: any, esriType: any): any => ({ jimuName: name, name, alias, type, esriType })
    const base = String(widgetLabel || 'Trace Network')
    return RESULT_KINDS.map((kind: ResultKind) => {
      const dsId = outputDataSourceId(id, kind)
      const label = `${base} (${kind === 'line' ? t('dataPipes') : t('dataValves')})`
      return {
        id: dsId,
        type: DataSourceTypes.FeatureLayer,
        label,
        originDataSources: [],
        isOutputFromWidget: true,
        isDataInDataSourceInstance: false,
        geometryType: esriGeometryType(kind),
        layerId: dsId + '__layer',
        schema: {
          label,
          idField: FIELD_OBJECTID,
          fields: {
            [FIELD_OBJECTID]: field(FIELD_OBJECTID, 'ObjectID', JimuFieldType.Number, EsriFieldType.OID),
            [FIELD_NAME]: field(FIELD_NAME, t('fieldName'), JimuFieldType.String, EsriFieldType.String),
            [FIELD_RESULT]: field(FIELD_RESULT, t('fieldResult'), JimuFieldType.String, EsriFieldType.String),
            [FIELD_TRACE]: field(FIELD_TRACE, t('fieldTrace'), JimuFieldType.String, EsriFieldType.String),
            [FIELD_CODE]: field(FIELD_CODE, t('fieldCode'), JimuFieldType.String, EsriFieldType.String)
          }
        }
      }
    })
  }
  const setResultsAsData = (on: boolean): void => {
    onSettingChange({ id, config: (config as any).set('publishResultsAsData', on) }, on ? resultOutputDataSources() : [])
  }

  const hint = (text: string, color?: string): React.ReactElement => (
    <p style={{ margin: '4px 0 0 0', fontSize: '12px', lineHeight: 1.45, color: color || tokens.textSecondary }}>{text}</p>
  )
  const layerName = (layerId: number): string => {
    const hit = layers.find((l: ServiceLayerInfo) => l.id === Number(layerId))
    return hit ? hit.name : ''
  }
  const numberRow = (key: string, label: string, min: number): React.ReactElement => (
    <SettingRow flow="wrap" label={label}>
      <div style={{ width: '100%' }}>
        <NumericInput
          size="sm"
          min={min}
          precision={0}
          aria-label={label}
          value={Number(value(key))}
          onChange={(v: number) => { if (v !== null && v !== undefined && !isNaN(Number(v))) setConfig(key, Number(v)) }}
          style={{ width: '100%' }}
        />
        {layerName(Number(value(key))) && hint(layerName(Number(value(key))))}
      </div>
    </SettingRow>
  )
  const switchRow = (key: string, label: string): React.ReactElement => (
    <SettingRow label={label}>
      <Switch
        checked={value(key) !== false}
        aria-label={label}
        onChange={(e: any) => { setConfig(key, !!e.target.checked) }}
      />
    </SettingRow>
  )

  return (
    <div className="widget-setting-trace-network">
      <SettingSection title={t('mapSection')}>
        <SettingRow flow="wrap" label={t('selectMap')}>
          <MapWidgetSelector useMapWidgetIds={useMapWidgetIds} onSelect={onMapSelected} />
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('serviceSection')}>
        <SettingRow flow="wrap" label={t('serviceUrl')}>
          <div style={{ width: '100%' }}>
            <TextInput
              size="sm"
              type="text"
              aria-label={t('serviceUrl')}
              aria-invalid={urlText !== '' && !urlOk}
              placeholder="https://.../FeatureServer"
              value={urlText}
              onChange={(e: any) => { setUrlText(e.target.value) }}
              onAcceptValue={commitUrl}
              onBlur={commitUrl}
            />
            {urlText !== '' && !urlOk ? hint(t('serviceUrlBad'), tokens.danger) : hint(t('serviceUrlHint'))}
          </div>
        </SettingRow>
        <SettingRow flow="wrap">
          <div style={{ width: '100%' }}>
            <Button size="sm" type="primary" disabled={!urlOk || readState === 'reading'} onClick={() => { void readLayers() }}>
              {readState === 'reading' ? t('reading') : t('readLayers')}
            </Button>
            <div role="status" aria-live="polite">
              {readState === 'ok' && hint(t('readOk'))}
              {readState === 'noNetwork' && hint(t('readNoNetwork'), tokens.danger)}
              {readState === 'failed' && hint(t('readFailed'), tokens.danger)}
            </div>
          </div>
        </SettingRow>
        <SettingRow flow="wrap" label={t('gdbVersion')}>
          <div style={{ width: '100%' }}>
            <TextInput
              size="sm"
              type="text"
              aria-label={t('gdbVersion')}
              defaultValue={String(value('gdbVersion') || '')}
              onAcceptValue={(v: string) => { setConfig('gdbVersion', String(v || '').trim()) }}
            />
            {hint(t('gdbVersionHint'))}
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('layersSection')}>
        {numberRow('lineLayerId', t('lineLayer'), 0)}
        {numberRow('valveLayerId', t('valveLayer'), 0)}
        {numberRow('sourceLayerId', t('sourceLayer'), -1)}
        <SettingRow flow="wrap">{hint(t('sourceLayerHint'))}</SettingRow>
        <SettingRow flow="wrap" label={t('otherLayers')}>
          <div style={{ width: '100%' }}>
            <TextInput
              size="sm"
              type="text"
              aria-label={t('otherLayers')}
              value={otherText}
              onChange={(e: any) => { setOtherText(e.target.value) }}
              onAcceptValue={(v: string) => { setConfig('otherLayerIds', parseIdList(v)) }}
              onBlur={() => { setConfig('otherLayerIds', parseIdList(otherText)) }}
            />
            {hint(t('otherLayersHint'))}
          </div>
        </SettingRow>
        <SettingRow flow="wrap" label={t('labelField')}>
          <div style={{ width: '100%' }}>
            <TextInput
              size="sm"
              type="text"
              aria-label={t('labelField')}
              defaultValue={String(value('labelField') || '')}
              onAcceptValue={(v: string) => { setConfig('labelField', String(v || '').trim()) }}
            />
            {hint(t('labelFieldHint'))}
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('toolsSection')}>
        {switchRow('enableShutoff', t('enableShutoff'))}
        {switchRow('enableConnected', t('enableConnected'))}
        {switchRow('enableCopy', t('enableCopy'))}
        {switchRow('showHelp', t('showHelp'))}
        <SettingRow label={t('resultsAsData')}>
          <Switch
            checked={resultsAsDataEnabled(config)}
            aria-label={t('resultsAsData')}
            onChange={(e: any) => { setResultsAsData(!!e.target.checked) }}
          />
        </SettingRow>
        <SettingRow flow="wrap">{hint(t('resultsAsDataHint'))}</SettingRow>
        {switchRow('telemetry', t('telemetry'))}
        <SettingRow flow="wrap">{hint(t('telemetryHint'))}</SettingRow>
      </SettingSection>
    </div>
  )
}
