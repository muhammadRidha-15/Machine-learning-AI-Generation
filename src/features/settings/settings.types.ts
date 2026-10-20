// filepath: src/features/settings/settings.types.ts

export type ProviderId = '9router' | 'gemini' | 'claude' | 'openai'
export type TabId = 'provider' | 'memory' | 'library'

export interface TabHeaderInfo {
  title: string
  description: string
}

export const TAB_HEADERS: Record<TabId, TabHeaderInfo> = {
  provider: {
    title: 'Provider',
    description: 'Konfigurasi provider AI, API key, dan endpoint model.',
  },
  memory: {
    title: 'Memory',
    description: 'Pengaturan memori percakapan, retensi konteks, dan batas token.',
  },
  library: {
    title: 'Library',
    description: 'Manajemen pustaka lokal, dependensi paket, dan template script.',
  },
}

export interface ProviderConfig {
  provider: ProviderId
  is_active: boolean
  api_key_hint: string
  api_key?: string
  selected_model: string
}

export interface ProviderMeta {
  id: ProviderId
  label: string
  endpoint: string
  dynamicModels: boolean
  models: string[]
  placeholderKey: string
  description: string
}
