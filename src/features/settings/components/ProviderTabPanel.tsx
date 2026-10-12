// filepath: src/features/settings/components/ProviderTabPanel.tsx

import { useState, useEffect } from 'react'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { ProviderMeta, ProviderConfig } from '../settings.types'
import { LuCheck, LuCircleAlert, LuRefreshCw, LuZap } from 'react-icons/lu'

interface ProviderTabPanelProps {
  meta: ProviderMeta
  activeProviderId: string
  onActiveProviderChanged: (newActiveId: string) => void
}

export function ProviderTabPanel({ meta, activeProviderId, onActiveProviderChanged }: ProviderTabPanelProps) {
  const [apiKey, setApiKey] = useState('')
  const [keyHint, setKeyHint] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [selectedModel, setSelectedModel] = useState('')
  const [fetchingModels, setFetchingModels] = useState(false)
  const [status, setStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')

  const isActive = activeProviderId === meta.id

  useEffect(() => {
    loadProviderData()
  }, [meta.id])

  async function loadProviderData() {
    setApiKey('')
    setStatus('idle')
    setErrorMsg('')
    setModels([])
    try {
      const config = await tauriInvoke<ProviderConfig>('cmd_get_provider_config', {
        provider: meta.id,
      })
      setKeyHint(config.api_key_hint || '')
      const savedModel = config.selected_model || ''
      setSelectedModel(savedModel)

      if (config.api_key_hint) {
        fetchAvailableModels(undefined, savedModel)
      }
    } catch {
      setKeyHint('')
      setModels([])
    }
  }

  async function fetchAvailableModels(overrideKey?: string, preserveModel?: string) {
    setFetchingModels(true)
    setErrorMsg('')
    try {
      const modelList = await tauriInvoke<string[]>('cmd_fetch_provider_models', {
        provider: meta.id,
        apiKey: overrideKey || undefined,
      })
      setModels(modelList)
      if (modelList.length > 0) {
        const targetModel = preserveModel || selectedModel
        if (targetModel && modelList.includes(targetModel)) {
          setSelectedModel(targetModel)
        } else {
          setSelectedModel(modelList[0])
        }
      } else {
        setModels([])
      }
    } catch {
      setModels([])
    } finally {
      setFetchingModels(false)
    }
  }

  function handleKeyBlur() {
    if (apiKey.trim()) {
      fetchAvailableModels(apiKey.trim())
    }
  }

  async function handleSaveAndTest() {
    if (!apiKey.trim() && !keyHint) {
      setErrorMsg('API Key tidak boleh kosong')
      return
    }

    setStatus('testing')
    setErrorMsg('')

    try {
      // 1. Save config to DB & Rust memory
      await tauriInvoke('cmd_set_provider_config', {
        provider: meta.id,
        apiKey: apiKey.trim() || undefined,
        model: selectedModel || undefined,
      })

      // 2. Set provider active
      await tauriInvoke('cmd_set_active_provider', { provider: meta.id })
      onActiveProviderChanged(meta.id)

      // 3. Test connection
      const ok = await tauriInvoke<boolean>('cmd_test_provider_connection', { provider: meta.id })
      if (ok) {
        setStatus('success')
        const currentKey = apiKey.trim()
        setApiKey('')
        const updated = await tauriInvoke<ProviderConfig>('cmd_get_provider_config', { provider: meta.id })
        setKeyHint(updated.api_key_hint || '')
        await fetchAvailableModels(currentKey || undefined, selectedModel)
      } else {
        setStatus('error')
        setErrorMsg(`Gagal terhubung ke provider ${meta.label}. Pastikan API key dan model valid.`)
      }
    } catch (e) {
      setStatus('error')
      setErrorMsg(String(e))
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header Info */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '12px 16px',
          borderRadius: 'var(--radius-md)',
          backgroundColor: isActive ? 'var(--color-primary-subtle, rgba(61, 122, 95, 0.1))' : 'var(--color-surface-raised)',
          border: isActive ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
        }}
      >
        <div>
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            {meta.description}
          </span>
          {isActive && (
            <span
              style={{
                marginLeft: '8px',
                fontSize: '10px',
                fontWeight: 600,
                color: 'var(--color-primary)',
                padding: '2px 8px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-primary)',
              }}
            >
              PROVIDER AKTIF
            </span>
          )}
        </div>
      </div>

      {/* Endpoint Readonly */}
      <div>
        <label
          style={{
            display: 'block',
            fontSize: '12px',
            fontWeight: 500,
            color: 'var(--color-text-secondary)',
            marginBottom: '6px',
          }}
        >
          Endpoint URL:
        </label>
        <input
          type="text"
          disabled
          value={meta.endpoint}
          style={{
            width: '100%',
            padding: '8px 12px',
            fontSize: '14px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface-raised)',
            color: 'var(--color-text-tertiary)',
            boxSizing: 'border-box',
          }}
        />
      </div>

      {/* API Key */}
      <div>
        <label
          style={{
            display: 'block',
            fontSize: '12px',
            fontWeight: 500,
            color: 'var(--color-text-secondary)',
            marginBottom: '6px',
          }}
        >
          API Key {meta.label}:
        </label>
        <input
          type="password"
          placeholder={keyHint ? `••••••••${keyHint}` : meta.placeholderKey}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          onBlur={handleKeyBlur}
          style={{
            width: '100%',
            padding: '8px 12px',
            fontSize: '14px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-ground)',
            color: 'var(--color-text-primary)',
            boxSizing: 'border-box',
            outline: 'none',
          }}
        />
        {keyHint && (
          <span style={{ fontSize: '12px', color: 'var(--color-success)', marginTop: '4px', display: 'block' }}>
            Key tersimpan (akhiran: ...{keyHint})
          </span>
        )}
      </div>

      {/* Model Selection */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <label style={{ fontSize: '12px', fontWeight: 500, color: 'var(--color-text-secondary)' }}>
            Pilih Model:
          </label>
          <button
            onClick={() => fetchAvailableModels(apiKey || undefined)}
            disabled={fetchingModels || (!apiKey && !keyHint)}
            style={{
              background: 'none',
              border: 'none',
              color: fetchingModels || (!apiKey && !keyHint) ? 'var(--color-text-tertiary)' : 'var(--color-primary)',
              fontSize: '12px',
              cursor: fetchingModels || (!apiKey && !keyHint) ? 'not-allowed' : 'pointer',
              padding: '2px 4px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <LuRefreshCw size={13} className={fetchingModels ? 'animate-spin' : ''} />
            {fetchingModels ? 'Loading...' : 'Refresh List'}
          </button>
        </div>

        {models.length > 0 ? (
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            style={{
              width: '100%',
              padding: '8px 12px',
              fontSize: '14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-ground)',
              color: 'var(--color-text-primary)',
              boxSizing: 'border-box',
              outline: 'none',
            }}
          >
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ) : (
          <select
            disabled
            style={{
              width: '100%',
              padding: '8px 12px',
              fontSize: '14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-surface-raised)',
              color: 'var(--color-text-tertiary)',
              boxSizing: 'border-box',
              cursor: 'not-allowed',
            }}
          >
            <option value="">
              {fetchingModels
                ? 'Memuat daftar model dari API...'
                : 'Hubungkan API Key & Simpan Provider untuk memuat model dari API'}
            </option>
          </select>
        )}
      </div>

      {/* Status Alert */}
      {errorMsg && (
        <div
          style={{
            padding: '8px 12px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-error-subtle, rgba(239, 68, 68, 0.1))',
            border: '1px solid var(--color-error)',
            color: 'var(--color-error)',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <LuCircleAlert size={16} />
          {errorMsg}
        </div>
      )}

      {status === 'success' && (
        <div
          style={{
            padding: '8px 12px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-success-subtle, rgba(16, 185, 129, 0.1))',
            border: '1px solid var(--color-success)',
            color: 'var(--color-success)',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <LuCheck size={16} />
          Terhubung ke provider {meta.label}!
        </div>
      )}

      {/* Action Button */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
        <button
          onClick={handleSaveAndTest}
          disabled={status === 'testing'}
          style={{
            padding: '8px 20px',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            backgroundColor: 'var(--color-primary)',
            color: 'white',
            fontSize: '14px',
            fontWeight: 500,
            cursor: status === 'testing' ? 'not-allowed' : 'pointer',
            opacity: status === 'testing' ? 0.7 : 1,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <LuZap size={14} />
          {status === 'testing' ? 'Menghubungkan...' : 'Simpan & Aktifkan Provider'}
        </button>
      </div>
    </div>
  )
}
