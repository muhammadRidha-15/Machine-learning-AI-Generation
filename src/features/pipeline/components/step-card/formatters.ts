/**
 * Helper to strip try-except wrappers from Python scripts for clean display.
 */
export function stripTryExceptWrapper(code: string): string {
  const tryExceptPattern = /try:\s*\n([\s\S]*?)\nexcept\s+[^:]*:/
  const match = code.match(tryExceptPattern)

  if (match && match[1]) {
    return match[1].trim()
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
