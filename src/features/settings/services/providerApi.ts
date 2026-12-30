// filepath: src/features/settings/services/providerApi.ts

import { tauriInvoke } from '../../../shared/utils/tauri'
import { ProviderId, ProviderConfigResponse } from '../settings.types'

export interface ProviderBackendConfig extends ProviderConfigResponse {
  api_key?: string
  selected_model?: string
  base_url?: string
}

export const providerApi = {
  getActiveProvider: () =>
    tauriInvoke<string>('cmd_get_active_provider'),

  getProviderConfig: (provider: ProviderId) =>
    tauriInvoke<ProviderBackendConfig>('cmd_get_provider_config', { provider }),

  fetchProviderModels: (provider: ProviderId, apiKey: string, baseUrl?: string) => {
    if (provider === '9router') {
      return tauriInvoke<string[]>('cmd_fetch_provider_models', { provider, apiKey })
    }
    return tauriInvoke<string[]>('cmd_fetch_provider_models', {
      provider,
      apiKey,
      baseUrl: baseUrl?.trim() ?? '',
    })
  },

  saveProviderConfig: (
    provider: ProviderId,
    apiKey?: string,
    model?: string,
    baseUrl?: string
  ) =>
    tauriInvoke('cmd_set_provider_config', {
      provider,
      apiKey,
      model,
      baseUrl,
    }),

  setActiveProvider: (provider: ProviderId) =>
    tauriInvoke('cmd_set_active_provider', { provider }),

  testProviderConnection: (provider: ProviderId) =>
    tauriInvoke<boolean>('cmd_test_provider_connection', { provider }),
}
