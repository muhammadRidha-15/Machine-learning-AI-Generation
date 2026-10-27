import { describe, expect, it } from 'vitest'
import type { StepResult } from '../../../../types'
import { getExecutionPreview, getRichImageSources, getRichTextOutputs } from './executionOutput'

const result: StepResult = {
  success: true,
  stdout: '',
  stderr: '',
  output_csv_path: null,
  new_profile: null,
  execution_time_ms: 1,
  generated_script: '',
  provider_used: 'system',
  execution_output: {
    preview: '  table preview  ',
    error: null,
    diagnostics: { execution_count: 1, states: [], discarded_display_count: 0, truncated: false },
    displays: [
      { mime_type: 'image/png', data: 'abc', is_base64: true },
      { mime_type: 'text/plain', data: 'display text', is_base64: false },
      { mime_type: 'text/html', data: '<b>HTML output</b>', is_base64: false },
    ],
  },
}

describe('execution output compatibility mapper', () => {
  it('keeps the safe preview and supported rich outputs', () => {
    expect(getExecutionPreview(result)).toBe('table preview')
    expect(getRichImageSources(result)).toEqual(['data:image/png;base64,abc'])
    expect(getRichTextOutputs(result)).toEqual(['display text', 'HTML output'])
  })
})
