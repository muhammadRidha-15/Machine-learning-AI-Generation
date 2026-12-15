import { getAlgorithmsByCategory, getAlgorithmCatalogEntry } from '../../types/algorithms'
import type { DatasetAlgorithmCandidate, RecommendedAlgorithm } from '../../types'
import type { ObjectiveSpec } from './interview.types'
import type { TaskTypeDescriptor } from '../../shared/types/taskTypes'

export function getAlgorithmOptions(spec: ObjectiveSpec, recommendation: RecommendedAlgorithm | null,
  datasetAlgorithmCandidates: DatasetAlgorithmCandidate[], taskType: TaskTypeDescriptor) {
  const manualOptions = taskType.algorithmCategories
    .flatMap((category) => getAlgorithmsByCategory(category))
    .map((a) => a.name)
  const getConfidenceScore = (name: string): number => {
    const recName = recommendation?.algorithm?.toLowerCase() || spec.algorithm?.toLowerCase() || ''
    const lowerName = name.toLowerCase()
    if (recName && (lowerName.includes(recName) || recName.includes(lowerName))) return 95
    return getAlgorithmCatalogEntry(name)?.base_score ?? 60
  }

  const getExplanation = (name: string, isTopRec: boolean): string => {
    if (isTopRec && recommendation?.explanation) return recommendation.explanation
    return getAlgorithmCatalogEntry(name)?.short_explanation ?? 'Model alternatif dengan karakteristik standar untuk pengujian pembanding.'
  }

  return (
    datasetAlgorithmCandidates.length > 0
      ? datasetAlgorithmCandidates.map((c) => ({
          name: c.name,
          isTopRec: c.is_recommended,
          confidence: c.confidence,
          explanation: c.explanation,
        }))
      : manualOptions
          .map((name) => {
            const recName = spec.algorithm?.toLowerCase() || recommendation?.algorithm?.toLowerCase() || ''
            const lowerName = name.toLowerCase()
            const isTopRec = recName ? lowerName === recName || recName.includes(lowerName) : false
            const confidence = isTopRec ? 95 : getConfidenceScore(name)
            const explanation = getExplanation(name, isTopRec)
            return { name, isTopRec, confidence, explanation }
          })
          .sort((a, b) => b.confidence - a.confidence)

  )
}
