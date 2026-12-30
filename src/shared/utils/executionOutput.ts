// filepath: src/shared/utils/executionOutput.ts
import type { JupyterDisplayOutput, PlannedStep, StepResult } from '../../types'
import { normalizePlots, plotTitle } from './plotUtils'

export function getExecutionPreview(result: StepResult): string | null {
  return result.execution_output?.preview?.trim() || null
}

export function getRichImageSources(result: StepResult): string[] {
  return (result.execution_output?.displays ?? [])
    .filter((display): display is JupyterDisplayOutput => display.mime_type.startsWith('image/') && Boolean(display.data))
    .map((display) => (
      display.is_base64
        ? `data:${display.mime_type};base64,${display.data}`
        : display.data
    ))
}

export function getRichTextOutputs(result: StepResult): string[] {
  return (result.execution_output?.displays ?? [])
    .filter((display) => ['text/plain', 'text/html'].includes(display.mime_type) && Boolean(display.data))
    .map((display) => display.mime_type === 'text/html' ? htmlToText(display.data) : display.data)
    .filter(Boolean)
}

export interface StepPlotItem {
  stepId: string
  stepName: string
  key: string
  title: string
  url: string
}

/**
 * Collect every plot from successful steps: evaluation `result.plots` plus inline
 * diagnostic images (`richImages`) emitted by preprocessing/other steps. Deduped by URL.
 */
export function collectStepPlotItems(steps: PlannedStep[]): StepPlotItem[] {
  const seen = new Set<string>()
  const items: StepPlotItem[] = []
  const push = (item: StepPlotItem) => {
    if (seen.has(item.url)) return
    seen.add(item.url)
    items.push(item)
  }

  for (const step of steps) {
    const result = step.execution_result
    if (!result || result.success === false) continue

    for (const entry of normalizePlots(result.plots)) {
      push({
        stepId: step.id,
        stepName: step.step_name,
        key: `${step.id}-${entry.key}`,
        title: plotTitle(step.step_type) || entry.title,
        url: entry.url,
      })
    }

    getRichImageSources(result).forEach((url, idx) => {
      push({
        stepId: step.id,
        stepName: step.step_name,
        key: `${step.id}-rich-${idx}`,
        title: plotTitle(step.step_type),
        url,
      })
    })
  }

  return items
}

function htmlToText(html: string): string {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? ''
  }
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}
