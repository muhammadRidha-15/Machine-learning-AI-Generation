// filepath: src/features/settings/components/ProviderSettings4GridAndCustomEndpoint.test.tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { ProviderTabPanel } from './ProviderTabPanel'
import { ProviderPicker } from './ProviderPicker'
import { ProviderConfigForm } from './ProviderConfigForm'
import { PROVIDERS } from '../../providers.config'
import { ProviderDraftMap, ProviderBaselineMap } from '../../settings.types'

const mockTauriInvoke = vi.fn()
vi.mock('../../../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

describe('TASK-087: ProviderPicker 4-Grid Cards UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders all 4 providers in a responsive 4-grid layout with acronym avatars and subtitles', () => {
    const onSelect = vi.fn()
    render(
      <ProviderPicker
        providers={PROVIDERS}
        selectedId="9router"
        activeId="9router"
        onSelect={onSelect}
      />
    )

    // Acronym avatars
    expect(screen.getByText('9R')).toBeInTheDocument()
    expect(screen.getByText('G')).toBeInTheDocument()
    expect(screen.getByText('CL')).toBeInTheDocument()
    expect(screen.getByText('OA')).toBeInTheDocument()

    // Subtitles
    expect(screen.getByText('localhost:20128')).toBeInTheDocument()
    expect(screen.getByText('Direct Cloud API')).toBeInTheDocument()
    expect(screen.getByText('api.anthropic.com')).toBeInTheDocument()
    expect(screen.getByText('api.openai.com')).toBeInTheDocument()

    // Labels
    expect(screen.getByText('9Router Gateway')).toBeInTheDocument()
    expect(screen.getByText('Google Gemini')).toBeInTheDocument()
    expect(screen.getByText('Anthropic Claude')).toBeInTheDocument()
    expect(screen.getByText('OpenAI')).toBeInTheDocument()
  })

  it('displays status badges "Aktif", "Draf", and "Tersedia" based on active status and draft modifications', () => {
    const onSelect = vi.fn()

    const baselineMap: ProviderBaselineMap = {
      '9router': { apiKey: 'key-9r', model: 'model-9r', baseUrl: 'http://localhost:20128/v1' },
      gemini: { apiKey: 'key-g', model: 'model-g', baseUrl: 'https://generativelanguage.googleapis.com' },
      claude: { apiKey: 'key-cl', model: 'model-cl', baseUrl: 'https://api.anthropic.com/v1' },
      openai: { apiKey: 'key-oa', model: 'model-oa', baseUrl: 'https://api.openai.com/v1' },
    }

    const draftMap: ProviderDraftMap = {
      '9router': { apiKey: 'key-9r', model: 'model-9r', baseUrl: 'http://localhost:20128/v1' },
      gemini: { apiKey: 'key-g', model: 'model-g', baseUrl: 'https://generativelanguage.googleapis.com' },
      // Claude has modified draft
      claude: { apiKey: 'key-cl-MODIFIED', model: 'model-cl', baseUrl: 'https://api.anthropic.com/v1' },
      openai: { apiKey: 'key-oa', model: 'model-oa', baseUrl: 'https://api.openai.com/v1' },
    }

    render(
      <ProviderPicker
        providers={PROVIDERS}
        selectedId="9router"
        activeId="9router"
        onSelect={onSelect}
        draftMap={draftMap}
        baselineMap={baselineMap}
      />
    )

    // 9router is active -> Aktif
    expect(screen.getByText('Aktif')).toBeInTheDocument()

    // Claude is modified -> Draf
    expect(screen.getByText('Draf')).toBeInTheDocument()

    // Gemini and OpenAI are unmodified and inactive -> Tersedia
    const tersediaBadges = screen.getAllByText('Tersedia')
    expect(tersediaBadges.length).toBe(2)
  })

  it('shows custom host in subtitle when baseUrl has been customized', () => {
    const onSelect = vi.fn()
    const draftMap: ProviderDraftMap = {
      '9router': { apiKey: 'k', model: 'm', baseUrl: 'http://custom-proxy.internal:8080/v1' },
      gemini: { apiKey: 'k', model: 'm', baseUrl: 'https://generativelanguage.googleapis.com' },
      claude: { apiKey: 'k', model: 'm', baseUrl: 'https://api.anthropic.com/v1' },
      openai: { apiKey: 'k', model: 'm', baseUrl: 'https://api.openai.com/v1' },
    }

    render(
      <ProviderPicker
        providers={PROVIDERS}
        selectedId="9router"
        activeId="9router"
        onSelect={onSelect}
        draftMap={draftMap}
      />
    )

    expect(screen.getByText('custom-proxy.internal:8080')).toBeInTheDocument()
  })

  it('supports keyboard navigation and triggers onSelect via Enter and Space keys', () => {
    const onSelect = vi.fn()
    render(
      <ProviderPicker
        providers={PROVIDERS}
        selectedId="9router"
        activeId="9router"
        onSelect={onSelect}
      />
    )

    const geminiCard = screen.getByRole('button', { name: /Google Gemini/i })
    expect(geminiCard).toHaveAttribute('tabindex', '0')

    // Press Enter
    fireEvent.keyDown(geminiCard, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('gemini')

    // Press Space
    const claudeCard = screen.getByRole('button', { name: /Anthropic Claude/i })
    fireEvent.keyDown(claudeCard, { key: ' ' })
    expect(onSelect).toHaveBeenCalledTimes(2)
    expect(onSelect).toHaveBeenLastCalledWith('claude')
  })
})

describe('TASK-087: ProviderConfigForm Custom Editable Endpoint & Field Redesign', () => {
  const defaultMeta = PROVIDERS[0] // 9router
  const defaultDraft = {
    apiKey: 'sk-test-key-12345',
    model: 'model-alpha',
    baseUrl: 'http://localhost:20128/v1',
  }

  it('renders endpoint input as enabled and editable, and triggers onDraftChange on typing', () => {
    const onDraftChange = vi.fn()
    render(
      <ProviderConfigForm
        meta={defaultMeta}
        draft={defaultDraft}
        isActive={true}
        models={['model-alpha', 'model-beta']}
        isFetchingModels={false}
        modelFetchError={null}
        status="idle"
        errorMsg=""
        onDraftChange={onDraftChange}
        onApiKeyBlur={vi.fn()}
        onRefreshModels={vi.fn()}
        onSaveAndActivate={vi.fn()}
      />
    )

    const endpointInput = document.getElementById('provider-endpoint-url') as HTMLInputElement
    expect(endpointInput).toBeInTheDocument()
    expect(endpointInput).not.toBeDisabled()
    expect(endpointInput.value).toBe('http://localhost:20128/v1')

    fireEvent.change(endpointInput, { target: { value: 'http://127.0.0.1:9999/v1' } })
    expect(onDraftChange).toHaveBeenCalledWith({ baseUrl: 'http://127.0.0.1:9999/v1' })
  })

  it('shows "Reset ke Default" button when endpoint is customized and resets baseUrl on click', () => {
    const onDraftChange = vi.fn()
    const customDraft = {
      ...defaultDraft,
      baseUrl: 'http://custom-url:3000/v1',
    }

    const { rerender } = render(
      <ProviderConfigForm
        meta={defaultMeta}
        draft={customDraft}
        isActive={true}
        models={['model-alpha']}
        isFetchingModels={false}
        modelFetchError={null}
        status="idle"
        errorMsg=""
        onDraftChange={onDraftChange}
        onApiKeyBlur={vi.fn()}
        onRefreshModels={vi.fn()}
        onSaveAndActivate={vi.fn()}
      />
    )

    const resetButton = screen.getByRole('button', { name: /Reset ke Default/i })
    expect(resetButton).toBeInTheDocument()

    fireEvent.click(resetButton)
    expect(onDraftChange).toHaveBeenCalledWith({ baseUrl: '' })

    // When reset back to empty string, button disappears and input renders empty
    rerender(
      <ProviderConfigForm
        meta={defaultMeta}
        draft={{ ...defaultDraft, baseUrl: '' }}
        isActive={true}
        models={['model-alpha']}
        isFetchingModels={false}
        modelFetchError={null}
        status="idle"
        errorMsg=""
        onDraftChange={onDraftChange}
        onApiKeyBlur={vi.fn()}
        onRefreshModels={vi.fn()}
        onSaveAndActivate={vi.fn()}
      />
    )

    expect(screen.queryByRole('button', { name: /Reset ke Default/i })).not.toBeInTheDocument()
    const input = document.getElementById('provider-endpoint-url') as HTMLInputElement
    expect(input.value).toBe('')
    expect(input.placeholder).toBe(defaultMeta.endpoint)
  })

  it('renders API Key field with AES-256-GCM encryption badge and interactive password visibility toggle', () => {
    render(
      <ProviderConfigForm
        meta={defaultMeta}
        draft={defaultDraft}
        isActive={true}
        models={['model-alpha']}
        isFetchingModels={false}
        modelFetchError={null}
        status="idle"
        errorMsg=""
        onDraftChange={vi.fn()}
        onApiKeyBlur={vi.fn()}
        onRefreshModels={vi.fn()}
        onSaveAndActivate={vi.fn()}
      />
    )

    // Encryption badge
    expect(screen.getByText(/Terenkripsi AES-256-GCM \(enc:v1:\.\.\.\)/i)).toBeInTheDocument()

    // API Key input is password initially
    const apiKeyInput = document.getElementById('provider-api-key') as HTMLInputElement
    expect(apiKeyInput.type).toBe('password')

    // Visibility toggle button
    const toggleButton = screen.getByRole('button', { name: /Tampilkan/i })
    expect(toggleButton).toBeInTheDocument()

    // Click "Tampilkan" -> changes input to text, button to "Sembunyikan"
    fireEvent.click(toggleButton)
    expect(apiKeyInput.type).toBe('text')
    expect(screen.getByRole('button', { name: /Sembunyikan/i })).toBeInTheDocument()

    // Click "Sembunyikan" -> changes back to password
    fireEvent.click(screen.getByRole('button', { name: /Sembunyikan/i }))
    expect(apiKeyInput.type).toBe('password')
  })

  it('renders model selection header with count badge, refresh button, and educational footnote', () => {
    const onRefresh = vi.fn()
    render(
      <ProviderConfigForm
        meta={defaultMeta}
        draft={defaultDraft}
        isActive={true}
        models={['model-1', 'model-2', 'model-3']}
        isFetchingModels={false}
        modelFetchError={null}
        status="idle"
        errorMsg=""
        onDraftChange={vi.fn()}
        onApiKeyBlur={vi.fn()}
        onRefreshModels={onRefresh}
        onSaveAndActivate={vi.fn()}
      />
    )

    expect(screen.getByText('3 Model Tersedia')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Refresh List/i })).toBeInTheDocument()
    expect(
      screen.getByText(/Model ini akan otomatis menerima injeksi skill domain machine learning/i)
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Refresh List/i }))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })
})

describe('TASK-087: ProviderTabPanel Custom Endpoint Dirty Tracking & Persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('triggers onDirtyChange when custom baseUrl is modified and reverts when restored to baseline', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({
          apiKey: 'key-9r',
          model: 'model-9r',
          baseUrl: 'http://localhost:20128/v1',
        })
      }
      return Promise.resolve(null)
    })

    const onDirtyChange = vi.fn()
    render(<ProviderTabPanel onDirtyChange={onDirtyChange} />)

    const endpointInput = (await screen.findByLabelText(/Endpoint URL 9Router Gateway/i)) as HTMLInputElement
    expect(endpointInput.value).toBe('http://localhost:20128/v1')

    // Initial clean state
    expect(onDirtyChange).not.toHaveBeenCalledWith(true)

    // Edit baseUrl -> onDirtyChange(true)
    fireEvent.change(endpointInput, { target: { value: 'http://custom-proxy:8080/v1' } })
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(true)
    })

    // Revert baseUrl to original baseline -> onDirtyChange(false)
    fireEvent.change(endpointInput, { target: { value: 'http://localhost:20128/v1' } })
    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(false)
    })
  })

  it('persists modified baseUrl to cmd_set_provider_config during save()', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({
          apiKey: 'key-9r',
          model: 'model-9r',
          baseUrl: 'http://localhost:20128/v1',
        })
      }
      if (cmd === 'cmd_set_provider_config' || cmd === 'cmd_set_active_provider') {
        return Promise.resolve()
      }
      return Promise.resolve(null)
    })

    const ref = { current: null as any }
    render(<ProviderTabPanel ref={ref} />)

    const endpointInput = (await screen.findByLabelText(/Endpoint URL 9Router Gateway/i)) as HTMLInputElement
    fireEvent.change(endpointInput, { target: { value: 'http://127.0.0.1:3000/v1' } })

    const result = await ref.current.save()
    expect(result.success).toBe(true)

    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_provider_config', {
      provider: '9router',
      apiKey: 'key-9r',
      model: 'model-9r',
      baseUrl: 'http://127.0.0.1:3000/v1',
    })
  })

  it('persists explicit empty string baseUrl: "" to cmd_set_provider_config when custom URL is cleared by user', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({
          apiKey: 'key-9r',
          model: 'model-9r',
          baseUrl: 'http://custom-proxy:9000/v1',
        })
      }
      if (cmd === 'cmd_set_provider_config' || cmd === 'cmd_set_active_provider') {
        return Promise.resolve()
      }
      return Promise.resolve(null)
    })

    const ref = { current: null as any }
    render(<ProviderTabPanel ref={ref} />)

    const endpointInput = (await screen.findByLabelText(/Endpoint URL 9Router Gateway/i)) as HTMLInputElement
    expect(endpointInput.value).toBe('http://custom-proxy:9000/v1')

    // User clears the custom endpoint
    fireEvent.change(endpointInput, { target: { value: '' } })
    expect(endpointInput.value).toBe('')

    // Save should NOT omit baseUrl or convert to undefined
    const result = await ref.current.save()
    expect(result.success).toBe(true)

    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_provider_config', {
      provider: '9router',
      apiKey: 'key-9r',
      model: 'model-9r',
      baseUrl: '',
    })

    // Input remains empty string and does not fall back visually to default endpoint
    expect(endpointInput.value).toBe('')
  })

  it('persists explicit empty string baseUrl: "" to cmd_set_provider_config when "Reset ke Default" is clicked', async () => {
    mockTauriInvoke.mockImplementation((cmd: string) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('9router')
      if (cmd === 'cmd_get_provider_config') {
        return Promise.resolve({
          apiKey: 'key-9r',
          model: 'model-9r',
          baseUrl: 'http://custom-proxy:9000/v1',
        })
      }
      if (cmd === 'cmd_set_provider_config' || cmd === 'cmd_set_active_provider') {
        return Promise.resolve()
      }
      return Promise.resolve(null)
    })

    const ref = { current: null as any }
    render(<ProviderTabPanel ref={ref} />)

    const resetButton = await screen.findByRole('button', { name: /Reset ke Default/i })
    expect(resetButton).toBeInTheDocument()

    // Click Reset ke Default
    fireEvent.click(resetButton)

    // Save should persist empty string to reset backend state
    const result = await ref.current.save()
    expect(result.success).toBe(true)

    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_provider_config', {
      provider: '9router',
      apiKey: 'key-9r',
      model: 'model-9r',
      baseUrl: '',
    })

    // Button disappears after reset
    expect(screen.queryByRole('button', { name: /Reset ke Default/i })).not.toBeInTheDocument()
  })

  it('distinguishes undefined from empty string on save and load', async () => {
    mockTauriInvoke.mockImplementation((cmd: string, args: any) => {
      if (cmd === 'cmd_get_active_provider') return Promise.resolve('gemini')
      if (cmd === 'cmd_get_provider_config') {
        if (args?.provider === 'gemini') {
          // Backend returns empty string explicitly
          return Promise.resolve({
            apiKey: 'key-gemini',
            model: 'gemini-1.5-pro',
            base_url: '',
          })
        }
        return Promise.resolve({
          apiKey: 'key-other',
          model: 'model-other',
          base_url: null,
        })
      }
      if (cmd === 'cmd_set_provider_config' || cmd === 'cmd_set_active_provider') {
        return Promise.resolve()
      }
      return Promise.resolve(null)
    })

    const ref = { current: null as any }
    render(<ProviderTabPanel ref={ref} activeProviderId="gemini" />)

    const endpointInput = (await screen.findByLabelText(/Endpoint URL Google Gemini/i)) as HTMLInputElement
    // Explicit empty string from backend is preserved (not replaced with default endpoint)
    expect(endpointInput.value).toBe('')

    // Modify API key only without touching baseUrl
    const keyInput = screen.getByLabelText(/API Key Google Gemini/i)
    fireEvent.change(keyInput, { target: { value: 'updated-key' } })

    const result = await ref.current.save()
    expect(result.success).toBe(true)

    // BaseUrl preserved as empty string
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_set_provider_config', {
      provider: 'gemini',
      apiKey: 'updated-key',
      model: 'gemini-1.5-pro',
      baseUrl: '',
    })
  })
})

describe('TASK-090: Semantic Design Tokens Migration (ProviderPicker & ProviderConfigForm)', () => {
  const defaultMeta = PROVIDERS[0]
  const defaultDraft = {
    apiKey: 'sk-test-key-12345',
    model: 'model-alpha',
    baseUrl: 'http://localhost:20128/v1',
  }

  it('renders ProviderPicker without any dark:* or neutral-* hardcoded classes', () => {
    const { container } = render(
      <ProviderPicker
        providers={PROVIDERS}
        selectedId="9router"
        activeId="9router"
        onSelect={vi.fn()}
      />
    )

    const allElements = container.querySelectorAll('*')
    for (const el of allElements) {
      const classAttr = el.getAttribute('class') || ''
      expect(classAttr).not.toMatch(/\bdark:/)
      expect(classAttr).not.toMatch(/\bneutral-\d+/)
      expect(classAttr).not.toMatch(/\bbg-neutral-\d+/)
      expect(classAttr).not.toMatch(/\btext-neutral-\d+/)
      expect(classAttr).not.toMatch(/\bborder-neutral-\d+/)
    }

    // Selected card has active variant from Card primitive
    const selectedPicker = screen.getByTestId('provider-picker-9router')
    expect(selectedPicker.className).toMatch(/border-primary/)

    // Unselected picker has interactive styling
    const unselectedPicker = screen.getByTestId('provider-picker-gemini')
    expect(unselectedPicker.className).toMatch(/hover:border-primary/)
  })

  it('renders ProviderConfigForm inputs and controls with semantic tokens and zero dark:* or neutral-* classes', () => {
    const { container } = render(
      <ProviderConfigForm
        meta={defaultMeta}
        draft={defaultDraft}
        isActive={true}
        models={['model-alpha', 'model-beta']}
        isFetchingModels={false}
        modelFetchError={null}
        status="idle"
        errorMsg=""
        onDraftChange={vi.fn()}
        onApiKeyBlur={vi.fn()}
        onRefreshModels={vi.fn()}
        onSaveAndActivate={vi.fn()}
      />
    )

    const allElements = container.querySelectorAll('*')
    for (const el of allElements) {
      const classAttr = el.getAttribute('class') || ''
      expect(classAttr).not.toMatch(/\bdark:/)
      expect(classAttr).not.toMatch(/\bneutral-\d+/)
      expect(classAttr).not.toMatch(/\bbg-neutral-\d+/)
      expect(classAttr).not.toMatch(/\btext-neutral-\d+/)
      expect(classAttr).not.toMatch(/\bborder-neutral-\d+/)
    }

    const apiKeyInput = document.getElementById('provider-api-key') as HTMLInputElement
    expect(apiKeyInput.className).toMatch(/bg-surface/)
    expect(apiKeyInput.className).toMatch(/text-text-primary/)
    expect(apiKeyInput.className).toMatch(/border-border/)

    const endpointInput = document.getElementById('provider-endpoint-url') as HTMLInputElement
    expect(endpointInput.className).toMatch(/bg-surface/)
    expect(endpointInput.className).toMatch(/text-text-primary/)
    expect(endpointInput.className).toMatch(/border-border/)

    const modelSelect = document.getElementById('provider-model-select') as HTMLSelectElement
    expect(modelSelect.className).toMatch(/bg-surface/)
    expect(modelSelect.className).toMatch(/text-text-primary/)
    expect(modelSelect.className).toMatch(/border-border/)
  })
})
