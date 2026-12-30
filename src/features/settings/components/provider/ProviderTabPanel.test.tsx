// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import { PROVIDERS } from '../../providers.config'
import { ProviderId } from '../../settings.types'

// Mock tauriInvoke
const mockTauriInvoke = vi.fn()
vi.mock('../../../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

import { ProviderTabPanel } from './ProviderTabPanel'
import { clearModelsCache } from '../../hooks/useProviderSettings'

describe('ProviderTabPanel (TASK-068 / TASK-069)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearModelsCache()
  })

  afterEach(() => {
    cleanup()
  })

  it('clears an active provider without testing the connection and activates 9router', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('deepseek')
      if (cmd === 'cmd_get_provider_config') return Promise.resolve({
        apiKey: args?.provider === 'deepseek' ? 'old-key' : '',
        baseUrl: args?.provider === 'deepseek' ? 'https://example.com' : null,
      })
      if (cmd === 'cmd_fetch_provider_models') return Promise.resolve([])
      return Promise.resolve(null)
    })
    render(<ProviderTabPanel />)
    fireEvent.change(await screen.findByLabelText(/API Key DeepSeek/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/Endpoint URL DeepSeek/i), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /Simpan & Aktifkan Provider/i }))
    await waitFor(() => expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_provider_config',
      expect.objectContaining({ provider: 'deepseek', apiKey: '', baseUrl: '' })))
    await waitFor(() => expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_active_provider', { provider: '9router' }))
    expect(mockTauriInvoke).not.toHaveBeenCalledWith('cmd_test_provider_connection', expect.anything())
  })

  it('clears the active provider through the settings save path', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('deepseek')
      if (cmd === 'cmd_get_provider_config') return Promise.resolve({
        apiKey: args?.provider === 'deepseek' ? 'old-key' : '',
        baseUrl: args?.provider === 'deepseek' ? 'https://example.com' : null,
      })
      if (cmd === 'cmd_fetch_provider_models') return Promise.resolve([])
      return Promise.resolve(null)
    })
    const ref = { current: null as any }
    render(<ProviderTabPanel ref={ref} />)
    fireEvent.change(await screen.findByLabelText(/API Key DeepSeek/i), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/Endpoint URL DeepSeek/i), { target: { value: '' } })
    expect((await ref.current.validate()).valid).toBe(true)
    await act(async () => {
      expect((await ref.current.save()).success).toBe(true)
    })
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_provider_config',
      expect.objectContaining({ provider: 'deepseek', apiKey: '', baseUrl: '' }))
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_active_provider', { provider: '9router' })
    expect(mockTauriInvoke).not.toHaveBeenCalledWith('cmd_test_provider_connection', expect.anything())
  })

  it('rejects a provider with base URL but no API key on activation', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('deepseek')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve(
          args?.provider === 'deepseek'
            ? { apiKey: '', baseUrl: 'https://custom.example/v1' }
            : { apiKey: '', baseUrl: null }
        )
      }
      return Promise.resolve(null)
    })
    render(<ProviderTabPanel />)
    fireEvent.change(await screen.findByLabelText(/Endpoint URL DeepSeek/i), {
      target: { value: 'https://custom.example/v1' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Simpan & Aktifkan Provider/i }))
    expect(await screen.findByText('Jika mengisi Base URL, API Key wajib diisi')).toBeInTheDocument()
    expect(mockTauriInvoke).not.toHaveBeenCalledWith('cmd_set_provider_config', expect.anything())
  })

  it('sends the draft custom base URL when fetching models for OpenAI Compatible', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('openai')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve(
          args?.provider === 'openai'
            ? { apiKey: 'sk-test', model: '', baseUrl: 'https://llm.internal.example/v1' }
            : { apiKey: '', model: '', baseUrl: null }
        )
      }
      if (cmd === 'cmd_fetch_provider_models') return Promise.resolve(['custom-model'])
      return Promise.resolve(null)
    })
    render(<ProviderTabPanel />)
    const apiKeyInput = (await screen.findByLabelText(/API Key OpenAI Compatible/i)) as HTMLInputElement
    fireEvent.blur(apiKeyInput)
    await waitFor(() => {
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_fetch_provider_models', {
        provider: 'openai',
        apiKey: 'sk-test',
        baseUrl: 'https://llm.internal.example/v1',
      })
    })
  })

  it('sends explicit empty baseUrl when draft base URL is cleared for OpenAI Compatible', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('openai')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve(
          args?.provider === 'openai'
            ? { apiKey: 'sk-test', model: '', baseUrl: 'https://old.example/v1' }
            : { apiKey: '', model: '', baseUrl: null }
        )
      }
      if (cmd === 'cmd_fetch_provider_models') return Promise.resolve(['default-model'])
      return Promise.resolve(null)
    })
    render(<ProviderTabPanel />)
    const endpointInput = await screen.findByLabelText(/Endpoint URL OpenAI Compatible/i)
    fireEvent.change(endpointInput, { target: { value: '' } })
    mockTauriInvoke.mockClear()
    fireEvent.blur(screen.getByLabelText(/API Key OpenAI Compatible/i))
    await waitFor(() => {
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_fetch_provider_models', {
        provider: 'openai',
        apiKey: 'sk-test',
        baseUrl: '',
      })
    })
  })

  it('sends empty baseUrl when draft base URL is whitespace-only for DeepSeek', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('deepseek')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve(
          args?.provider === 'deepseek'
            ? { apiKey: 'sk-test', model: '', baseUrl: 'https://old.example/v1' }
            : { apiKey: '', model: '', baseUrl: null }
        )
      }
      if (cmd === 'cmd_fetch_provider_models') return Promise.resolve(['deepseek-chat'])
      return Promise.resolve(null)
    })
    render(<ProviderTabPanel />)
    const endpointInput = await screen.findByLabelText(/Endpoint URL DeepSeek/i)
    fireEvent.change(endpointInput, { target: { value: '   ' } })
    mockTauriInvoke.mockClear()
    fireEvent.blur(screen.getByLabelText(/API Key DeepSeek/i))
    await waitFor(() => {
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_fetch_provider_models', {
        provider: 'deepseek',
        apiKey: 'sk-test',
        baseUrl: '',
      })
    })
  })

  it('resolves metadata strictly for 9router, deepseek, and openai in PROVIDERS registry', () => {
    const expectedIds: ProviderId[] = ['9router', 'deepseek', 'openai']
    const registeredIds = PROVIDERS.map((p) => p.id)

    expect(registeredIds).toEqual(expectedIds)
    expect(PROVIDERS).toHaveLength(3)

    for (const provider of PROVIDERS) {
      expect(provider.id).toBeDefined()
      expect(provider.label).toBeTruthy()
      expect(provider.endpoint).toBeTruthy()
      expect(typeof provider.dynamicModels).toBe('boolean')
      expect(Array.isArray(provider.models)).toBe(true)
      expect(provider.placeholderKey).toBeTruthy()
      expect(provider.description).toBeTruthy()
    }
  })

  it('resolves decrypted plaintext configurations for all 3 providers on mount to seed baseline and draft maps', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') {
        return Promise.resolve('9router')
      }
      if (cmd === 'cmd_get_provider_config') {
        const provider = args?.provider as string
        return Promise.resolve({
          apiKey: `plaintext-key-for-${provider}`,
          model: `model-for-${provider}`,
          baseUrl: `http://localhost/${provider}`,
        })
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    await waitFor(() => {
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_get_provider_config', { provider: '9router' })
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_get_provider_config', { provider: 'deepseek' })
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_get_provider_config', { provider: 'openai' })
    })

    // Selected provider (9router) should display its decrypted plaintext key
    const apiKeyInput = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(apiKeyInput.value).toBe('plaintext-key-for-9router')
  })

  it('sets an error state and renders an inline alert with a retry action when cmd_get_provider_config rejects on mount', async () => {
    let shouldFail = true
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') {
        return Promise.resolve('9router')
      }
      if (cmd === 'cmd_get_provider_config') {
        if (shouldFail) {
          return Promise.reject(new Error('Database decryption failed'))
        }
        const provider = args?.provider as string
        return Promise.resolve({
          apiKey: `recovered-key-${provider}`,
          model: `recovered-model-${provider}`,
        })
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    // Inline error alert should appear with retry button
    const alert = await screen.findByRole('alert')
    expect(alert).toBeInTheDocument()
    expect(alert.textContent).toMatch(/gagal memuat konfigurasi provider/i)

    const retryButton = screen.getByRole('button', { name: /coba lagi/i })
    expect(retryButton).toBeInTheDocument()

    // Now make next calls succeed and click retry
    shouldFail = false
    fireEvent.click(retryButton)

    // Alert should disappear and form should load recovered plaintext key
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
    const apiKeyInput = screen.getByLabelText(/API Key/i) as HTMLInputElement
    expect(apiKeyInput.value).toBe('recovered-key-9router')
  })

  it('initializes provider picker to active provider from store or defaults to 9router', async () => {
    // Case A: active provider in store is 'openai'
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') {
        return Promise.resolve('openai')
      }
      if (cmd === 'cmd_get_provider_config') {
        const provider = args?.provider as string
        return Promise.resolve({
          apiKey: `key-${provider}`,
          model: `model-${provider}`,
        })
      }
      return Promise.resolve(null)
    })

    const { unmount } = render(<ProviderTabPanel />)

    await waitFor(() => {
      const openaiPickerButton = screen.getByRole('button', { name: /OpenAI Compatible/i })
      expect(openaiPickerButton).toHaveAttribute('data-selected', 'true')
    })

    unmount()

    // Case B: active provider fails / rejects -> fallback to '9router'
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') {
        return Promise.reject(new Error('Unknown active provider'))
      }
      if (cmd === 'cmd_get_provider_config') {
        const provider = args?.provider as string
        return Promise.resolve({
          apiKey: `key-${provider}`,
          model: `model-${provider}`,
        })
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    await waitFor(() => {
      const routerPickerButton = screen.getByRole('button', { name: /9Router Gateway/i })
      expect(routerPickerButton).toHaveAttribute('data-selected', 'true')
    })
  })

  it('invokes cmd_fetch_provider_models only when apiKey.trim().length > 0 and does not trigger for empty API key', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({ apiKey: '', model: '' })
      }
      if (cmd === 'cmd_fetch_provider_models') {
        return Promise.resolve(['model-alpha', 'model-beta'])
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    const apiKeyInput = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(apiKeyInput.value).toBe('')

    // Blur on empty key -> must not trigger cmd_fetch_provider_models
    fireEvent.blur(apiKeyInput)
    expect(mockTauriInvoke).not.toHaveBeenCalledWith(
      'cmd_fetch_provider_models',
      expect.anything()
    )

    // Type whitespace-only key -> blur -> still must not trigger
    fireEvent.change(apiKeyInput, { target: { value: '   ' } })
    fireEvent.blur(apiKeyInput)
    expect(mockTauriInvoke).not.toHaveBeenCalledWith(
      'cmd_fetch_provider_models',
      expect.anything()
    )

    // Type valid key -> blur -> MUST trigger cmd_fetch_provider_models
    fireEvent.change(apiKeyInput, { target: { value: 'valid-api-key' } })
    fireEvent.blur(apiKeyInput)

    await waitFor(() => {
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_fetch_provider_models', {
        provider: '9router',
        apiKey: 'valid-api-key',
      })
    })
  })

  it('renders an inline error below model dropdown, retains user input, and keeps dropdown disabled with no fallback on cmd_fetch_provider_models failure', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('openai')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({ apiKey: 'sk-user-entered-key', model: '' })
      }
      if (cmd === 'cmd_fetch_provider_models') {
        return Promise.reject(new Error('Rate limit exceeded (429)'))
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    const apiKeyInput = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(apiKeyInput.value).toBe('sk-user-entered-key')

    // Trigger blur on non-empty key to invoke fetch
    fireEvent.blur(apiKeyInput)

    // Error message should appear below the model dropdown
    const modelError = await screen.findByTestId('model-fetch-error')
    expect(modelError).toBeInTheDocument()
    expect(modelError.textContent).toMatch(/gagal mengambil model/i)

    // User input is preserved
    expect(apiKeyInput.value).toBe('sk-user-entered-key')

    // Model select should be disabled with "Model tidak tersedia" — no fallback to defaults
    const modelSelect = screen.getByLabelText(/Pilih Model/i) as HTMLSelectElement
    expect(modelSelect).toBeDisabled()
    const optionValues = Array.from(modelSelect.options).map((opt) => opt.text)
    expect(optionValues).toContain('Model tidak tersedia')
  })

  it('preserves uncommitted inputs for previously selected provider in draftMap when switching providers in picker UI', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({ apiKey: '', model: '' })
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    // Start on 9router
    const apiKeyInput9Router = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    fireEvent.change(apiKeyInput9Router, { target: { value: 'draft-key-9router' } })
    expect(apiKeyInput9Router.value).toBe('draft-key-9router')

    // Switch to DeepSeek in picker
    const deepseekButton = screen.getByRole('button', { name: /DeepSeek/i })
    fireEvent.click(deepseekButton)

    const apiKeyInputDeepseek = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(apiKeyInputDeepseek.value).toBe('')
    fireEvent.change(apiKeyInputDeepseek, { target: { value: 'draft-key-deepseek' } })
    expect(apiKeyInputDeepseek.value).toBe('draft-key-deepseek')

    // Switch back to 9router in picker
    const routerButton = screen.getByRole('button', { name: /9Router Gateway/i })
    fireEvent.click(routerButton)

    // Uncommitted input for 9router is preserved
    const restored9RouterInput = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(restored9RouterInput.value).toBe('draft-key-9router')

    // Switch back to DeepSeek
    fireEvent.click(deepseekButton)
    const restoredDeepseekInput = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(restoredDeepseekInput.value).toBe('draft-key-deepseek')
  })

  it('restores uncommitted draft values without triggering backend re-fetch overwrites when switching back to previously edited provider', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({ apiKey: 'baseline-key', model: 'baseline-model' })
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    await screen.findByLabelText(/API Key/i)

    // Clear invoke counts after mount
    mockTauriInvoke.mockClear()

    // Edit 9router draft
    const input = screen.getByLabelText(/API Key/i) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'my-edited-draft' } })

    // Switch to OpenAI Compatible
    const openaiButton = screen.getByRole('button', { name: /OpenAI Compatible/i })
    fireEvent.click(openaiButton)

    // Switching should NOT invoke cmd_get_provider_config
    expect(mockTauriInvoke).not.toHaveBeenCalledWith('cmd_get_provider_config', expect.anything())

    // Switch back to 9router
    const routerButton = screen.getByRole('button', { name: /9Router Gateway/i })
    fireEvent.click(routerButton)

    // Switching back should NOT invoke cmd_get_provider_config
    expect(mockTauriInvoke).not.toHaveBeenCalledWith('cmd_get_provider_config', expect.anything())

    // Value must still be the uncommitted draft, not overwritten by baseline
    const restoredInput = screen.getByLabelText(/API Key/i) as HTMLInputElement
    expect(restoredInput.value).toBe('my-edited-draft')
  })
})

describe('ProviderTabPanel SettingsPanelHandle & onDirtyChange (TASK-071 / TASK-072)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearModelsCache()
  })

  afterEach(() => {
    cleanup()
  })

  it('exposes separate validate() and save() methods via SettingsPanelHandle ref', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({ apiKey: 'key-9router', model: 'model-9router' })
      }
      return Promise.resolve(null)
    })

    const ref = { current: null as any }
    render(<ProviderTabPanel ref={ref} />)

    await screen.findByLabelText(/API Key/i)

    expect(ref.current).toBeDefined()
    expect(typeof ref.current.validate).toBe('function')
    expect(typeof ref.current.save).toBe('function')
  })

  it('fires onDirtyChange with true when a field changes and false when reverted back to baseline', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({ apiKey: 'baseline-plaintext-key', model: 'gpt-4o' })
      }
      return Promise.resolve(null)
    })

    const onDirtyChange = vi.fn()
    render(<ProviderTabPanel onDirtyChange={onDirtyChange} />)

    const input = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(input.value).toBe('baseline-plaintext-key')

    // Initial load should not trigger dirty
    expect(onDirtyChange).not.toHaveBeenCalledWith(true)

    // User types new key -> onDirtyChange(true)
    fireEvent.change(input, { target: { value: 'edited-api-key' } })
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(true)
    })

    // User reverts back to baseline plaintext key -> onDirtyChange(false)
    fireEvent.change(input, { target: { value: 'baseline-plaintext-key' } })
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(false)
    })
  })

  it('diffs plaintext draft values directly against decrypted plaintext baseline values, preventing false dirty positives from backend enc:v1:<base64> ciphertext format', async () => {
    // Backend cmd_get_provider_config returns decrypted plaintext key (bypassing SQLite ciphertext)
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({ apiKey: 'my-decrypted-plaintext-key', model: 'model-1' })
      }
      return Promise.resolve(null)
    })

    const onDirtyChange = vi.fn()
    render(<ProviderTabPanel onDirtyChange={onDirtyChange} />)

    const input = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(input.value).toBe('my-decrypted-plaintext-key')

    // Clean baseline: typing identical plaintext does not trigger onDirtyChange(true)
    fireEvent.change(input, { target: { value: 'my-decrypted-plaintext-key' } })
    expect(onDirtyChange).not.toHaveBeenCalledWith(true)

    // Typing ciphertext-like string or modified value triggers dirty
    fireEvent.change(input, { target: { value: 'enc:v1:someciphertext' } })
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(true)
    })

    // Reverting to decrypted plaintext baseline key resets dirty to false
    fireEvent.change(input, { target: { value: 'my-decrypted-plaintext-key' } })
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(false)
    })
  })

  it('fails validate() without backend persistence when a draft is invalid, switches picker to invalid provider, focuses offending field, and returns valid: false', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        const provider = args?.provider as string
        if (provider === '9router') {
          return Promise.resolve({ apiKey: 'valid-9router-key', model: 'default' })
        }
        return Promise.resolve({ apiKey: '', model: '' })
      }
      return Promise.resolve(null)
    })

    const ref = { current: null as any }
    render(<ProviderTabPanel ref={ref} />)

    await screen.findByLabelText(/API Key/i)

    // Switch to DeepSeek and modify draft to have invalid empty key with changed model (modified draft)
    const deepseekButton = screen.getByRole('button', { name: /DeepSeek/i })
    fireEvent.click(deepseekButton)

    const deepseekKeyInput = screen.getByLabelText(/API Key/i) as HTMLInputElement
    // Type and clear or enter whitespace
    fireEvent.change(deepseekKeyInput, { target: { value: '   ' } })
    fireEvent.change(screen.getByLabelText(/Endpoint URL DeepSeek/i), { target: { value: 'https://example.com' } })

    // Switch back to 9router in UI
    const routerButton = screen.getByRole('button', { name: /9Router Gateway/i })
    fireEvent.click(routerButton)

    // Verify 9router is currently selected in UI
    expect(routerButton).toHaveAttribute('data-selected', 'true')

    // Call validate()
    const result = await ref.current.validate()

    expect(result.valid).toBe(false)
    expect(result.error).toBeTruthy()

    // No backend persistence should have fired
    expect(mockTauriInvoke).not.toHaveBeenCalledWith('cmd_set_provider_config', expect.anything())
    expect(mockTauriInvoke).not.toHaveBeenCalledWith('cmd_set_active_provider', expect.anything())

    // UI picker should have switched to invalid provider (DeepSeek)
    await waitFor(() => {
      expect(deepseekButton).toHaveAttribute('data-selected', 'true')
    })

    // Offending field should be focused
    const focusedInput = document.getElementById('provider-api-key')
    expect(document.activeElement).toBe(focusedInput)
  })

  it('calls save() after validation passes, calls cmd_set_provider_config only for modified drafts, calls cmd_set_active_provider, synchronizes baselineMap, fires onDirtyChange(false), and returns success: true', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        const provider = args?.provider as string
        return Promise.resolve({ apiKey: `initial-key-${provider}`, model: `model-${provider}` })
      }
      if (cmd === 'cmd_set_provider_config' || cmd === 'cmd_set_active_provider') {
        return Promise.resolve()
      }
      return Promise.resolve(null)
    })

    const ref = { current: null as any }
    const onDirtyChange = vi.fn()
    render(<ProviderTabPanel ref={ref} onDirtyChange={onDirtyChange} />)

    const input9Router = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    // Modify only 9router
    fireEvent.change(input9Router, { target: { value: 'new-key-for-9router' } })

    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(true)
    })

    // Validation passes
    const validResult = await ref.current.validate()
    expect(validResult.valid).toBe(true)

    // Save
    const saveResult = await ref.current.save()
    expect(saveResult.success).toBe(true)

    // Expect cmd_set_provider_config called for modified 9router
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_provider_config', {
      provider: '9router',
      apiKey: 'new-key-for-9router',
      model: expect.anything(),
      baseUrl: expect.anything(),
    })

    // Expect cmd_set_provider_config NOT called for unmodified providers
    expect(mockTauriInvoke).not.toHaveBeenCalledWith(
      'cmd_set_provider_config',
      expect.objectContaining({ provider: 'deepseek' })
    )
    expect(mockTauriInvoke).not.toHaveBeenCalledWith(
      'cmd_set_provider_config',
      expect.objectContaining({ provider: 'openai' })
    )

    // Expect cmd_set_active_provider called
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_active_provider', {
      provider: '9router',
    })

    // onDirtyChange(false) fired
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
  })
})

describe('ProviderTabPanel Model Caching & Auto-Fetch Persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearModelsCache()
  })

  afterEach(() => {
    cleanup()
  })

  it('automatically fetches dynamic models on mount when active provider has non-empty apiKey and models not cached', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        const provider = args?.provider as string
        return Promise.resolve({
          apiKey: provider === '9router' ? 'valid-auto-fetch-key' : '',
          model: '',
        })
      }
      if (cmd === 'cmd_fetch_provider_models') {
        return Promise.resolve(['model-auto-1', 'model-auto-2'])
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    await waitFor(() => {
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_fetch_provider_models', {
        provider: '9router',
        apiKey: 'valid-auto-fetch-key',
      })
    })

    const modelSelect = (await screen.findByLabelText(/Pilih Model/i)) as HTMLSelectElement
    await waitFor(() => {
      expect(modelSelect).not.toBeDisabled()
      const optionTexts = Array.from(modelSelect.options).map((opt) => opt.text)
      expect(optionTexts).toContain('model-auto-1')
      expect(optionTexts).toContain('model-auto-2')
    })
  })

  it('persists fetched models across unmount and remount without re-fetching from backend', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({
          apiKey: 'cached-test-key',
          model: 'model-auto-1',
        })
      }
      if (cmd === 'cmd_fetch_provider_models') {
        return Promise.resolve(['model-auto-1', 'model-auto-2'])
      }
      return Promise.resolve(null)
    })

    // Mount 1: fetches models
    const { unmount } = render(<ProviderTabPanel />)

    await waitFor(() => {
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_fetch_provider_models', {
        provider: '9router',
        apiKey: 'cached-test-key',
      })
    })

    const modelSelect = (await screen.findByLabelText(/Pilih Model/i)) as HTMLSelectElement
    await waitFor(() => {
      expect(modelSelect).not.toBeDisabled()
    })

    // Unmount (simulates closing Settings modal)
    unmount()
    mockTauriInvoke.mockClear()

    // Mount 2: reopening Settings modal
    render(<ProviderTabPanel />)

    // Models should immediately be available from cache without triggering cmd_fetch_provider_models again
    const remountedSelect = (await screen.findByLabelText(/Pilih Model/i)) as HTMLSelectElement
    await waitFor(() => {
      expect(remountedSelect).not.toBeDisabled()
      const optionTexts = Array.from(remountedSelect.options).map((opt) => opt.text)
      expect(optionTexts).toContain('model-auto-1')
      expect(optionTexts).toContain('model-auto-2')
    })

    expect(mockTauriInvoke).not.toHaveBeenCalledWith('cmd_fetch_provider_models', expect.anything())
  })

  it('displays configured model in dropdown when modelsMap is empty', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({
          apiKey: '',
          model: 'preconfigured-model-xyz',
        })
      }
      return Promise.resolve(null)
    })

    render(<ProviderTabPanel />)

    const modelSelect = (await screen.findByLabelText(/Pilih Model/i)) as HTMLSelectElement
    await waitFor(() => {
      expect(modelSelect).not.toBeDisabled()
      const optionTexts = Array.from(modelSelect.options).map((opt) => opt.text)
      expect(optionTexts).toContain('preconfigured-model-xyz')
      expect(modelSelect.value).toBe('preconfigured-model-xyz')
    })
  })
})
