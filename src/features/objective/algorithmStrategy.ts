export function getAlgorithmStrategyError(
  algorithm: string | null | undefined,
  mode: 'single' | 'multi' | null | undefined,
  candidates: readonly string[] | null | undefined,
): string | null {
  if (!algorithm?.trim()) return 'Pilih algoritma terlebih dahulu.'
  if (mode === 'multi' && new Set(candidates?.map(name => name.trim()).filter(Boolean)).size < 2) {
    return 'Pilih minimal 2 kandidat model sebelum menerapkan strategi.'
  }
  return null
}
