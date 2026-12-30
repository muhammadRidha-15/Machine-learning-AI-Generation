import { describe, expect, it } from 'vitest'
import catalog from '../../ai-reference/algorithms/catalog.json'
import {
  ALGORITHM_CATALOG,
  ALGORITHMS,
  getAlgorithmCatalogEntry,
  getAlgorithmMetadata,
  isSupportedAlgorithm,
} from './algorithms'

describe('algorithm catalog', () => {
  it('derives algorithms and aliases from catalog.json', () => {
    const entries = catalog as unknown as typeof ALGORITHM_CATALOG
    expect(ALGORITHM_CATALOG.map((entry) => entry.id)).toEqual(entries.map((entry) => entry.id))
    expect(Object.keys(ALGORITHMS)).toEqual(entries.map((entry) => entry.id))
    for (const entry of entries) {
      for (const alias of entry.aliases) {
        expect(isSupportedAlgorithm(alias)).toBe(true)
      }
    }
  })

  it('exposes catalog metadata for known names and rejects removed algorithms', () => {
    expect(getAlgorithmMetadata('rf')?.name).toBe('Random Forest')
    expect(getAlgorithmCatalogEntry('svc')?.base_score).toBe(66)
    expect(getAlgorithmCatalogEntry('XGBoost')?.short_explanation).toContain('Performa sangat tinggi')
    for (const removed of ['Gradient Boosting', 'KNN', 'Decision Tree', 'LightGBM', 'CatBoost']) {
      expect(isSupportedAlgorithm(removed)).toBe(false)
    }
  })
})
