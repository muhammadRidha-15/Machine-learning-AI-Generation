import { getAlgorithmsByCategory } from '../../types/algorithms'
import type { DatasetAlgorithmCandidate, RecommendedAlgorithm } from '../../types'
import type { ObjectiveSpec } from './interview.types'

export function getAlgorithmOptions(spec: ObjectiveSpec, recommendation: RecommendedAlgorithm | null,
  datasetAlgorithmCandidates: DatasetAlgorithmCandidate[], isClustering: boolean, isRegression: boolean) {
  const manualOptions = (isClustering
    ? [...getAlgorithmsByCategory('clustering'), ...getAlgorithmsByCategory('anomaly_detection')]
    : getAlgorithmsByCategory(isRegression ? 'regression' : 'classification')).map(a => a.name)
  const getConfidenceScore = (name: string): number => {
    const recName = recommendation?.algorithm?.toLowerCase() || spec.algorithm?.toLowerCase() || ''
    const lowerName = name.toLowerCase()
    if (recName && (lowerName.includes(recName) || recName.includes(lowerName))) return 95
    if (lowerName.includes('random forest') || lowerName.includes('xgboost') || lowerName.includes('lightgbm')) return 88
    if (lowerName.includes('decision tree') || lowerName.includes('logistic') || lowerName.includes('linear regression')) return 76
    if (lowerName.includes('svm') || lowerName.includes('svr') || lowerName.includes('kmeans') || lowerName.includes('hierarchical')) return 64
    if (lowerName.includes('naive bayes') || lowerName.includes('knn') || lowerName.includes('gmm')) return 52
    return 60
  }

  const getExplanation = (name: string, isTopRec: boolean): string => {
    if (isTopRec && recommendation?.explanation) return recommendation.explanation
    const lowerName = name.toLowerCase()
    if (lowerName.includes('random forest')) return 'Sangat unggul untuk data tabular dengan relasi non-linear, tahan terhadap outlier.'
    if (lowerName.includes('xgboost')) return 'Akurasi sangat tinggi untuk pola data kompleks dan fitur heterogen.'
    if (lowerName.includes('decision tree')) return 'Struktur pohon keputusan sangat mudah diinterpretasikan.'
    if (lowerName.includes('logistic') || lowerName.includes('linear regression')) return 'Model linier sederhana yang cepat dan efisien sebagai baseline.'
    if (lowerName.includes('svm') || lowerName.includes('svr')) return 'Efektif pada dataset berdimensi tinggi.'
    if (lowerName.includes('naive bayes')) return 'Komputasi sangat cepat dan ringan untuk baseline awal.'
    if (lowerName.includes('kmeans') || lowerName.includes('hierarchical') || lowerName.includes('gmm')) return 'Cocok untuk segmentasi data tanpa supervisi label target.'
    if (lowerName.includes('knn')) return 'Sederhana dan fleksibel tanpa asumsi distribusi data.'
    return 'Model alternatif dengan karakteristik standar untuk pengujian pembanding.'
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
