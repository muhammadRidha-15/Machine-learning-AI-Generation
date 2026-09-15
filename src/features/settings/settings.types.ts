// filepath: src/features/settings/settings.types.ts

export type ProviderId = '9router' | 'gemini' | 'claude' | 'openai'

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
