/**
 * Helper to strip try-except wrappers from Python scripts for clean display.
 * Only strips if the entire script starts with an outer system `try:` block.
 */
export function stripTryExceptWrapper(code: string): string {
  if (!code) return ''
  const trimmed = code.trim()
  if (!trimmed.startsWith('try:')) {
    return code
  }

  const outerWrapperPattern = /^try:\s*\n([\s\S]*?)\nexcept(?:\s+[^:\n]+)?:\s*(?:[^\n]*print[^\n]*|[^\n]*pass|[^\n]*raise)?\s*$/
  const match = trimmed.match(outerWrapperPattern)

  if (match && match[1]) {
    const lines = match[1].split('\n')
    const unindented = lines.map((line) => (line.startsWith('    ') ? line.slice(4) : line)).join('\n')
    return unindented.trim()
  }

  return code
}

/**
 * Strips configuration parameters, parenthetical notes, or extra descriptions from technique names.
 * Example: "train/test split with train-only fitting" -> "train/test split"
 * Example: "median imputation (dengan KNN)" -> "median imputation"
 * Example: "StandardScaler (with_mean=True)" -> "StandardScaler"
 */
export function cleanTechniqueName(technique: string | null | undefined): string {
  if (!technique) return ''
  let cleaned = technique.trim()

  // Remove trailing "with ..." configuration phrases
  cleaned = cleaned.replace(/\s+with\s+.*$/i, '')
  // Remove parenthetical details e.g. (test_size=0.2, random_state=42) or (dengan KNN)
  cleaned = cleaned.replace(/\s*\([^)]*\)/g, '')
  // Remove parameter equals patterns e.g. test_size=0.2
  cleaned = cleaned.replace(/\s*[a-zA-Z_]+\s*=\s*[\w.-]+/g, '')

  return cleaned.trim() || technique.trim()
}
