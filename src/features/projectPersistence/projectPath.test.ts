import { describe, expect, it } from 'vitest'
import { ensureProjectExtension } from './projectPath'

describe('ensureProjectExtension', () => {
  it('appends .mlflow for a Save As filename without the project extension', () => {
    expect(ensureProjectExtension('C:/work/analysis')).toBe('C:/work/analysis.mlflow')
  })

  it('preserves an existing .mlflow extension regardless of casing', () => {
    expect(ensureProjectExtension('C:/work/analysis.MLFLOW')).toBe('C:/work/analysis.MLFLOW')
  })
})
