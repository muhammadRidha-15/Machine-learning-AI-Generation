// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { PROVIDERS } from '../providers.config'
import { ProviderId } from '../settings.types'

// Mock tauriInvoke
const mockTauriInvoke = vi.fn()
vi.mock('../../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

import { ProviderTabPanel } from './ProviderTabPanel'

describe('ProviderTabPanel (TASK-068 / TASK-069)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('resolves metadata strictly for 9router, gemini, claude, and openai in PROVIDERS registry', () => {
    const expectedIds: ProviderId[] = ['9router', 'gemini', 'claude', 'openai']
    const registeredIds = PROVIDERS.map((p) => p.id)

    expect(registeredIds).toEqual(expectedIds)
    expect(PROVIDERS).toHaveLength(4)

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

  it('resolves decrypted plaintext configurations for all 4 providers on mount to seed baseline and draft maps', async () => {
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
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_get_provider_config', { provider: 'gemini' })
      expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_get_provider_config', { provider: 'claude' })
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
    // Case A: active provider in store is 'claude'
    mockTauriInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'cmd_get_active_provider') {
        return Promise.resolve('claude')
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
      const claudePickerButton = screen.getByRole('button', { name: /Anthropic Claude/i })
      expect(claudePickerButton).toHaveAttribute('data-selected', 'true')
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

  it('renders an inline error below model dropdown, retains user input, and falls back to default models on cmd_fetch_provider_models failure', async () => {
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

    // Model select should fall back to default configured models for openai ('gpt-4o', etc.)
    const modelSelect = screen.getByLabelText(/Pilih Model/i) as HTMLSelectElement
    const optionValues = Array.from(modelSelect.options).map((opt) => opt.value)
    expect(optionValues).toContain('gpt-4o')
    expect(optionValues).toContain('gpt-4o-mini')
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

    // Switch to Gemini in picker
    const geminiButton = screen.getByRole('button', { name: /Google Gemini/i })
    fireEvent.click(geminiButton)

    const apiKeyInputGemini = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(apiKeyInputGemini.value).toBe('')
    fireEvent.change(apiKeyInputGemini, { target: { value: 'draft-key-gemini' } })
    expect(apiKeyInputGemini.value).toBe('draft-key-gemini')

    // Switch back to 9router in picker
    const routerButton = screen.getByRole('button', { name: /9Router Gateway/i })
    fireEvent.click(routerButton)

    // Uncommitted input for 9router is preserved
    const restored9RouterInput = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(restored9RouterInput.value).toBe('draft-key-9router')

    // Switch back to Gemini
    fireEvent.click(geminiButton)
    const restoredGeminiInput = (await screen.findByLabelText(/API Key/i)) as HTMLInputElement
    expect(restoredGeminiInput.value).toBe('draft-key-gemini')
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

    // Switch to Claude
    const claudeButton = screen.getByRole('button', { name: /Anthropic Claude/i })
    fireEvent.click(claudeButton)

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
