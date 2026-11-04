const PROJECT_EXTENSION = '.mlflow'

/** Preserves an explicit project extension and appends the default for bare filenames. */
export function ensureProjectExtension(path: string): string {
  return path.toLocaleLowerCase().endsWith(PROJECT_EXTENSION) ? path : `${path}${PROJECT_EXTENSION}`
}
