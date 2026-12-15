// filepath: src/shared/types/taskTypes.test.ts
import { describe, expect, it } from 'vitest'
import { TASK_TYPES, lookupTaskType, taskTypeFor } from './taskTypes'
import { ALGORITHMS, getAlgorithmsByCategory } from '../../types/algorithms'

describe('task type registry', () => {
  it('resolves every alias to exactly one descriptor', () => {
    for (const task of TASK_TYPES) {
      for (const name of task.names) {
        expect(lookupTaskType(name)?.id).toBe(task.id)
      }
      expect(lookupTaskType(task.id.toUpperCase())?.id).toBe(task.id)
    }
  })

  it('does not register non-classification task types', () => {
    for (const problemType of ['regression', 'clustering', 'anomaly_detection', 'unsupervised', 'time_series', '']) {
      expect(lookupTaskType(problemType)).toBeUndefined()
    }
    expect(lookupTaskType(null)).toBeUndefined()
  })

  it('falls back to classification for unknown values', () => {
    expect(taskTypeFor('regression').id).toBe('classification')
    expect(taskTypeFor('time_series').id).toBe('classification')
    expect(taskTypeFor(undefined).id).toBe('classification')
  })

  it('keeps classification default candidates', () => {
    expect(taskTypeFor('classification').defaultCandidates).toEqual([
      'XGBoost',
      'Random Forest',
      'Logistic Regression',
      'Support Vector Machine (SVM)',
      'Neural Network (MLP Classifier)',
    ])
  })

  it('keeps primary metric ordering', () => {
    expect(taskTypeFor('classification').primaryMetricKeys).toEqual(['accuracy', 'f1', 'precision', 'recall', 'roc_auc'])
  })

  it('keeps fallback algorithm', () => {
    expect(taskTypeFor('classification').fallbackAlgorithm).toBe('Random Forest')
  })

  it('only exposes classification algorithms in the catalog', () => {
    expect(Object.values(ALGORITHMS).every((algo) => algo.category === 'classification')).toBe(true)
    expect(getAlgorithmsByCategory('classification').length).toBe(Object.keys(ALGORITHMS).length)
  })
})
