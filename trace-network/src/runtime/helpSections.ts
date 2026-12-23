import type { HelpSection } from './components/HelpPopup'

/**
 * Flags the widget computes from config. widget.tsx builds these with the same checks the
 * render code uses, so the guide never describes a trace or button the widget is not showing.
 */
export interface HelpFeatures {
  isolation: boolean
  connected: boolean
  copy: boolean
  /** Trace results as data is on in settings. */
  resultsAsData?: boolean
  hasSource: boolean
  /* names exactly as the interface shows them */
  labels: HelpLabels
}

export interface HelpLabels {
  types: string
  starts: string
  add: string
  run: string
  results: string
  reset: string
  isolation: string
  connected: string
  connectedValves: string
  copy: string
  clear: string
}

type T = (id: string, values?: Record<string, string>) => string

export function buildHelpSections (t: T, f: HelpFeatures): HelpSection[] {
  const L = f.labels

  const sections: HelpSection[] = [
    {
      key: 'start',
      icon: 'play',
      title: t('helpStartTitle'),
      ordered: true,
      body: [
        t('helpStart1', { types: L.types }),
        t('helpStart2', { starts: L.starts, add: L.add }),
        t('helpStart3', { run: L.run }),
        t('helpStart4', { results: L.results })
      ]
    }
  ]

  if (f.isolation || f.connected) {
    sections.push({
      key: 'types',
      icon: 'list',
      title: t('helpTypesTitle'),
      intro: t('helpTypesIntro'),
      body: [
        ...(f.isolation ? [t('helpTypeIsolation', { name: L.isolation }), t('helpTypeIsolation2')] : []),
        ...(f.connected ? [t('helpTypeConnected', { name: L.connected }), t('helpTypeConnectedValves', { name: L.connectedValves })] : [])
      ]
    })
  }

  sections.push({
    key: 'points',
    icon: 'pin',
    title: t('helpPointsTitle'),
    body: [
      t('helpPoints1'),
      t('helpPoints2'),
      t('helpPoints3'),
      t('helpPoints4'),
      t('helpPoints5', { reset: L.reset })
    ]
  })

  sections.push({
    key: 'result',
    icon: 'analysis',
    title: t('helpResultTitle'),
    body: [
      t('helpResult1'),
      ...(f.isolation ? [t('helpResultIsolation', { name: L.isolation })] : []),
      t('helpResult2'),
      ...(f.copy ? [t('helpResultCopy', { copy: L.copy })] : []),
      ...(f.resultsAsData ? [t('helpResultData', { clear: L.clear })] : []),
      t('helpResult3', { clear: L.clear }),
      t('helpResultConditional')
    ]
  })

  sections.push({
    key: 'trouble',
    icon: 'exclamation-mark-triangle',
    title: t('helpTroubleTitle'),
    body: [
      t('helpTroubleNoPipe'),
      ...(f.isolation && f.hasSource ? [t('helpTroubleNotFed')] : []),
      t('helpTroubleWrong'),
      t('helpTroubleError', { run: L.run }),
      t('helpTroubleSetup'),
      t('helpTroubleContact')
    ]
  })

  sections.push({
    key: 'tips',
    icon: 'lightbulb',
    title: t('helpTipsTitle'),
    body: [
      t('helpTips1'),
      t('helpTips2'),
      t('helpTips3', { run: L.run })
    ]
  })

  return sections
}
