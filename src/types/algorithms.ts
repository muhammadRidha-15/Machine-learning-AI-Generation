// filepath: src/types/algorithms.ts

import catalog from '../../ai-reference/algorithms/catalog.json'

export type AlgorithmCategory = 'classification'

export type AlgorithmType =
  | 'xgboost'
  | 'random_forest'
  | 'logistic_regression'
  | 'svm'
  | 'mlp_classifier'

export interface AlgorithmMetadata {
  id: AlgorithmType
  name: string
  category: AlgorithmCategory
  description: string
  icon?: string
  sklearnClass?: string
  requiresScaling: boolean
  handlesCategoricalNatively: boolean
  availability: 'stable' | 'beta' | 'experimental'
}

export interface AlgorithmCatalogEntry {
  id: string
  name: string
  category: string
  description: string
  short_explanation: string
  icon: string
  base_score: number
  default_candidate: boolean
  requires_scaling: boolean
  handles_categorical_natively: boolean
  availability: 'stable' | 'beta' | 'experimental'
  python_module: string
  python_class: string
  required_package: string | null
  init_snippet: string
  guide_file: string
  aliases: string[]
}

export const ALGORITHM_CATALOG = catalog as unknown as AlgorithmCatalogEntry[]

const normalizeAlgorithmKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')

const toMetadata = (entry: AlgorithmCatalogEntry): AlgorithmMetadata => ({
  id: entry.id as AlgorithmType,
  name: entry.name,
  category: entry.category as AlgorithmCategory,
  description: entry.description,
  icon: entry.icon,
  sklearnClass: `${entry.python_module}.${entry.python_class}`,
  requiresScaling: entry.requires_scaling,
  handlesCategoricalNatively: entry.handles_categorical_natively,
  availability: entry.availability,
})

export const ALGORITHMS = Object.fromEntries(
  ALGORITHM_CATALOG.map((entry) => [entry.id, toMetadata(entry)]),
) as Record<AlgorithmType, AlgorithmMetadata>

export const SUPPORTED_ALIASES = new Set(
  ALGORITHM_CATALOG.flatMap((entry) =>
    [entry.id, entry.name, ...entry.aliases]
      .map(normalizeAlgorithmKey)
      .filter(Boolean),
  ),
)

/** True bila nama/algoritma dikenal di katalog (id, nama resmi, atau alias). */
export function isSupportedAlgorithm(name: string | null | undefined): boolean {
  if (!name?.trim()) return false
  return SUPPORTED_ALIASES.has(normalizeAlgorithmKey(name))
}

export function getAlgorithmCatalogEntry(idOrName: string | null | undefined): AlgorithmCatalogEntry | undefined {
  if (!idOrName?.trim()) return undefined
  const normalized = normalizeAlgorithmKey(idOrName)
  if (!normalized) return undefined
  return ALGORITHM_CATALOG.find((entry) =>
    [entry.id, entry.name, ...entry.aliases].some((value) => normalizeAlgorithmKey(value) === normalized),
  )
}

export function getAlgorithmMetadata(idOrName: string): AlgorithmMetadata | undefined {
  const entry = getAlgorithmCatalogEntry(idOrName)
  return entry ? toMetadata(entry) : undefined
}

export function getAlgorithmsByCategory(category: AlgorithmCategory): AlgorithmMetadata[] {
  return Object.values(ALGORITHMS).filter(algo => algo.category === category)
}

export function getAvailableAlgorithms(): AlgorithmMetadata[] {
  return Object.values(ALGORITHMS).filter(algo => algo.availability === 'stable')
}
