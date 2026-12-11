// filepath: src/shared/utils/executionOutput.ts
import type { JupyterDisplayOutput, StepResult } from '../../types'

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

function htmlToText(html: string): string {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? ''
  }
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}
