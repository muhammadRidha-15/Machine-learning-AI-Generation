// filepath: src/features/settings/settings.types.ts

export type ProviderId = '9router' | 'gemini' | 'claude' | 'openai'
export type TabId = 'provider' | 'project' | 'memory' | 'library' | 'system'
export type SettingsTab = TabId

export interface TabHeaderInfo {
  title: string
  description: string
}

export const TAB_HEADERS: Record<TabId, TabHeaderInfo> = {
  provider: {
    title: 'Provider',
    description: 'Konfigurasi provider AI, API key, dan endpoint model.',
  },
  project: {
    title: 'Proyek',
    description: 'Izin akses data AI dan preferensi proyek yang sedang aktif.',
  },
  memory: {
    title: 'Memory',
    description: 'Pengaturan memori percakapan, retensi konteks, dan batas token.',
  },
  library: {
    title: 'Library',
    description: 'Manajemen pustaka lokal, dependensi paket, dan template script.',
  },
  system: {
    title: 'Sistem',
    description: 'Diagnostik aplikasi, log sistem, dan inspeksi runtime lokal.',
  },
}

export interface ProviderConfig {
  provider: ProviderId
  is_active: boolean
  api_key_hint: string
  api_key?: string
  selected_model: string
  baseUrl?: string
  base_url?: string
}

export interface ProviderConfigResponse {
  apiKey: string
  baseUrl?: string
  model?: string
}

export interface ProviderDraft {
  apiKey: string
  model: string
  baseUrl?: string
}

export type ProviderDraftMap = Record<ProviderId, ProviderDraft>
export type ProviderBaselineMap = Record<ProviderId, ProviderDraft>

export interface SettingsPanelHandle {
  validate: () => Promise<{ valid: boolean; error?: string }>
  save: () => Promise<{ success: boolean; error?: string }>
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
