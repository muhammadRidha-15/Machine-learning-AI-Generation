import type { AutoSavePreference } from './autoSaveController'

const STORAGE_KEY = 'mlflow-studio:auto-save-enabled'

export function createAutoSavePreference(storage: Storage | null = getBrowserStorage()): AutoSavePreference {
  return {
    read: () => storage?.getItem(STORAGE_KEY) === 'true',
    write: (enabled) => storage?.setItem(STORAGE_KEY, String(enabled)),
  }
}

function getBrowserStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}
