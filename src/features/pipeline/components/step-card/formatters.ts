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
