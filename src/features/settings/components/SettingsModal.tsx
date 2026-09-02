import { useState, useEffect } from 'react'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { LuSettings, LuX, LuCheck, LuCircleAlert, LuRefreshCw } from 'react-icons/lu'
import { MemorySettingsSection } from './MemorySettingsSection'

interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void
}

export function SettingsModal({ isOpen, onClose, onSaved }: SettingsModalProps) {
  const [apiKey, setApiKey] = useState('')
  const [keyHint, setKeyHint] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [selectedModel, setSelectedModel] = useState('')
  const [fetchingModels, setFetchingModels] = useState(false)
  const [status, setStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (isOpen) {
      loadInitialData()
    }
  }, [isOpen])

  async function loadInitialData() {
    try {
      const hint = await tauriInvoke<string>('cmd_get_9router_key_hint')
      setKeyHint(hint)
      if (hint) {
        fetchAvailableModels(undefined)
      }
    } catch {
      setKeyHint('')
    }
  }

  async function fetchAvailableModels(overrideKey?: string) {
    setFetchingModels(true)
    setErrorMsg('')
    try {
      const modelList = await tauriInvoke<string[]>('cmd_fetch_9router_models', {
        apiKey: overrideKey || undefined,
      })
      setModels(modelList)
      if (modelList.length > 0 && !selectedModel) {
        setSelectedModel(modelList[0])
      }
    } catch (e) {
      // jika belum ada key yang tersimpan
      setModels([])
    } finally {
      setFetchingModels(false)
    }
  }

  async function handleKeyBlur() {
    if (apiKey.trim()) {
      fetchAvailableModels(apiKey.trim())
    }
  }

  async function handleSaveAndTest() {
    if (!apiKey.trim() && !keyHint) {
      setErrorMsg('API key tidak boleh kosong')
      return
    }

    setStatus('testing')
    setErrorMsg('')

    try {
      // 1. Simpan Key & Model terpilih ke Rust
      if (apiKey.trim()) {
        await tauriInvoke('cmd_set_9router_key', {
          apiKey: apiKey.trim(),
          model: selectedModel || undefined,
        })
      } else if (selectedModel) {
        await tauriInvoke('cmd_set_9router_model', { model: selectedModel })
      }

      // 2. Test Koneksi
      const ok = await tauriInvoke<boolean>('cmd_check_ai_status')
      if (ok) {
        setStatus('success')
        setApiKey('')
        await loadInitialData()
        setTimeout(() => {
          onSaved()
          onClose()
          setStatus('idle')
        }, 1000)
      } else {
        setStatus('error')
        setErrorMsg('Gagal terhubung ke 9Router. Pastikan model yang dipilih aktif di 9Router kamu.')
      }
    } catch (e) {
      setStatus('error')
      setErrorMsg(String(e))
    }
  }

  if (!isOpen) return null

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
        backdropFilter: 'blur(4px)',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '680px',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '16px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--color-surface)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <LuSettings size={20} color="var(--color-primary)" />
            <h2 style={{ fontSize: '17px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
              Pengaturan Aplikasi & AI
            </h2>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-tertiary)',
              cursor: 'pointer',
              fontSize: '18px',
              lineHeight: 1,
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              borderRadius: '6px',
            }}
          >
            <LuX size={20} />
          </button>
        </div>

        {/* Content (Scrollable) */}
        <div
          style={{
            padding: '24px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
          }}
        >
          <div>
            <label
              style={{
                display: 'block',
                fontSize: '13px',
                fontWeight: 500,
                color: 'var(--color-text-secondary)',
                marginBottom: '6px',
              }}
            >
              Base Endpoint:
            </label>
            <input
              type="text"
              disabled
              value="http://localhost:20128/v1"
              style={{
                width: '100%',
                padding: '10px 12px',
                fontSize: '13px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-surface-raised)',
                color: 'var(--color-text-tertiary)',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label
              style={{
                display: 'block',
                fontSize: '13px',
                fontWeight: 500,
                color: 'var(--color-text-secondary)',
                marginBottom: '6px',
              }}
            >
              API Key 9Router:
            </label>
            <input
              type="password"
              placeholder={keyHint ? `••••••••${keyHint}` : 'Paste API Key 9Router di sini'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              onBlur={handleKeyBlur}
              style={{
                width: '100%',
                padding: '10px 12px',
                fontSize: '13px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-ground)',
                color: 'var(--color-text-primary)',
                boxSizing: 'border-box',
                outline: 'none',
              }}
            />
            {keyHint && (
              <span style={{ fontSize: '11px', color: 'var(--color-success)', marginTop: '4px', display: 'block' }}>
                Key tersimpan (akhiran: ...{keyHint})
              </span>
            )}
          </div>

          {/* Model / Combo Selector */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <label
                style={{
                  fontSize: '13px',
                  fontWeight: 500,
                  color: 'var(--color-text-secondary)',
                }}
              >
                Pilih Model / Combo 9Router:
              </label>
              <button
                onClick={() => fetchAvailableModels(apiKey || undefined)}
                disabled={fetchingModels}
                style={{
                  background: 'none',
                  border: 'none',
                  color: fetchingModels ? 'var(--color-text-tertiary)' : 'var(--color-primary)',
                  fontSize: '12px',
                  cursor: fetchingModels ? 'not-allowed' : 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <LuRefreshCw size={14} className={fetchingModels ? 'animate-spin' : ''} />
                {fetchingModels ? 'Loading...' : 'Refresh List'}
              </button>
            </div>

            {models.length > 0 ? (
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  fontSize: '13px',
                  borderRadius: '8px',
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
              <input
                type="text"
                placeholder="misal: kr/claude-sonnet-4.5 atau free-combo"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  fontSize: '13px',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-ground)',
                  color: 'var(--color-text-primary)',
                  boxSizing: 'border-box',
                  outline: 'none',
                }}
              />
            )}
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginTop: '4px', display: 'block' }}>
              Daftar model/combo ditarik otomatis dari endpoint 9Router kamu (`/v1/models`).
            </span>
          </div>

          {errorMsg && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                backgroundColor: 'var(--color-error-subtle)',
                border: '1px solid var(--color-error)',
                color: 'var(--color-error)',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <LuCircleAlert size={16} />
              {errorMsg}
            </div>
          )}

          {status === 'success' && (
            <div
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-success-subtle)',
              border: '1px solid var(--color-success)',
              color: 'var(--color-success)',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
            >
              <LuCheck size={16} />
              Terhubung ke 9Router!
            </div>
          )}

          {/* Section Phase 5: Memory & Self Learning */}
          <div style={{ marginTop: '8px' }}>
            <MemorySettingsSection />
          </div>
        </div>

        {/* Footer Actions */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px',
            backgroundColor: 'var(--color-surface)',
          }}
        >
          <button
            onClick={onClose}
            style={{
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              fontSize: '13px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Batal
          </button>
          <button
            onClick={handleSaveAndTest}
            disabled={status === 'testing'}
            style={{
              padding: '8px 20px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: 'white',
              fontSize: '13px',
              fontWeight: 500,
              cursor: status === 'testing' ? 'not-allowed' : 'pointer',
              opacity: status === 'testing' ? 0.7 : 1,
            }}
          >
            {status === 'testing' ? 'Menghubungkan...' : 'Simpan & Test Koneksi'}
          </button>
        </div>
      </div>
    </div>
  )
}
