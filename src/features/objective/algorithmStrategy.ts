import { isSupportedAlgorithm } from '../../types/algorithms'
import { TASK_TYPES } from '../../shared/types/taskTypes'

const CORE_MODELS = Array.from(new Set(TASK_TYPES.flatMap((task) => task.defaultCandidates)))

export function getAlgorithmStrategyError(
  algorithm: string | null | undefined,
  mode: 'single' | 'multi' | null | undefined,
  candidates: readonly string[] | null | undefined,
): string | null {
  if (!algorithm?.trim()) return 'Pilih algoritma terlebih dahulu.'
  if (!isSupportedAlgorithm(algorithm)) {
    return `Algoritma '${algorithm}' tidak lagi didukung. Pilih salah satu dari 5 model inti: ${CORE_MODELS.join(', ')}.`
  }
  if (mode === 'multi') {
    const invalid = (candidates ?? []).filter(name => name.trim() && !isSupportedAlgorithm(name))
    if (invalid.length > 0) {
      return `Algoritma ${invalid.map(name => `'${name}'`).join(', ')} tidak lagi didukung. Pilih kandidat dari 5 model inti: ${CORE_MODELS.join(', ')}.`
    }
    if (new Set(candidates?.map(name => name.trim()).filter(Boolean)).size < 2) {
      return 'Pilih minimal 2 kandidat model sebelum menerapkan strategi.'
    }
  }
  return null
}
