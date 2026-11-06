// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

// Mock tauri invoke
vi.mock('../../../shared/utils/tauri', () => ({
  tauriInvoke: vi.fn().mockResolvedValue('9router'),
}))

// Mock child components
vi.mock('./memory/MemorySettingsSection', () => ({
  MemorySettingsSection: () => <div data-testid="memory-section">Memory</div>,
}))

vi.mock('./provider/ProviderTabPanel', () => ({
  ProviderTabPanel: () => (
    <div data-testid="provider-panel">
      <input data-testid="provider-test-input" placeholder="api key" />
    </div>
  ),
}))

// Mock useFocusTrap to avoid ref issues in test env
vi.mock('../../../shared/hooks/useFocusTrap', () => ({
  useFocusTrap: () => ({ current: null }),
}))

import { SettingsModal } from './SettingsModal'

function createMockMatchMedia(matches: boolean) {
  const mql = {
    matches,
    media: '',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }
  return vi.fn(() => mql as unknown as MediaQueryList)
}

describe('SettingsModal', () => {
  const defaultProps = {
    isOpen: true,
    onClose: vi.fn(),
    onSaved: vi.fn(),
  }

  beforeEach(() => {
    window.matchMedia = createMockMatchMedia(false) // desktop by default
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('returns null when isOpen is false', () => {
    const { container } = render(
      <SettingsModal {...defaultProps} isOpen={false} />
    )
    expect(container.innerHTML).toBe('')
  })

  it('renders dialog with role="dialog" and aria-modal="true"', () => {
    render(<SettingsModal {...defaultProps} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
  })

  it('has aria-labelledby pointing to settings-modal-title', () => {
    render(<SettingsModal {...defaultProps} />)
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-labelledby', 'settings-modal-title')
  })

  it('renders title with id="settings-modal-title" and text "Pengaturan"', () => {
    render(<SettingsModal {...defaultProps} />)
    const title = document.getElementById('settings-modal-title')
    expect(title).toBeInTheDocument()
    expect(title!.textContent).toContain('Pengaturan')
  })

  it('renders close button with aria-label="Tutup"', () => {
    render(<SettingsModal {...defaultProps} />)
    const closeBtn = screen.getByLabelText('Tutup')
    expect(closeBtn).toBeInTheDocument()
  })

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn()
    render(<SettingsModal {...defaultProps} onClose={onClose} />)
    screen.getByLabelText('Tutup').click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('uses desktop 2-column layout when media query does not match', () => {
    window.matchMedia = createMockMatchMedia(false)
    render(<SettingsModal {...defaultProps} />)
    const nav = screen.getByRole('navigation')
    // In desktop mode, nav has border-r and body container is flex-row
    expect(nav.className).toContain('border-r')
    const bodyContainer = nav.parentElement!
    expect(bodyContainer.className).toContain('flex-row')
  })

  it('uses stacked layout when media query matches (compact)', () => {
    window.matchMedia = createMockMatchMedia(true)
    render(<SettingsModal {...defaultProps} />)
    const nav = screen.getByRole('navigation')
    // In compact mode, nav has border-b and body container is flex-col
    expect(nav.className).toContain('border-b')
    const bodyContainer = nav.parentElement!
    expect(bodyContainer.className).toContain('flex-col')
  })

  it('has independent scrollable nav and content panes', () => {
    render(<SettingsModal {...defaultProps} />)
    const nav = screen.getByRole('navigation')
    expect(nav.className).toContain('overflow-y-auto')
    expect(nav.className).toContain('min-h-0')

    const dialog = screen.getByRole('dialog')
    const contentPane = dialog.querySelector('.flex-1.overflow-y-auto.min-h-0')
    expect(contentPane).toBeInTheDocument()
  })

  it('unmounts cleanly when isOpen changes to false', () => {
    const { rerender } = render(<SettingsModal {...defaultProps} />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    rerender(<SettingsModal {...defaultProps} isOpen={false} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('updates dynamic right panel header title and description per active tab while static title remains unchanged', () => {
    render(<SettingsModal {...defaultProps} />)
    const staticTitle = document.getElementById('settings-modal-title')
    expect(staticTitle!.textContent).toContain('Pengaturan')

    // Initial tab: Provider
    expect(screen.getByText('Konfigurasi provider AI, API key, dan endpoint model.')).toBeInTheDocument()

    // Switch to Memory tab
    fireEvent.click(screen.getByRole('tab', { name: 'Memory' }))
    expect(staticTitle!.textContent).toContain('Pengaturan')
    expect(screen.getByText('Pengaturan memori percakapan, retensi konteks, dan batas token.')).toBeInTheDocument()

    // Switch to Library tab
    fireEvent.click(screen.getByRole('tab', { name: 'Library' }))
    expect(staticTitle!.textContent).toContain('Pengaturan')
    expect(screen.getByText('Manajemen pustaka lokal, dependensi paket, dan template script.')).toBeInTheDocument()

    // Switch to Sistem tab
    fireEvent.click(screen.getByRole('tab', { name: 'Sistem' }))
    expect(staticTitle!.textContent).toContain('Pengaturan')
    expect(screen.getByText('Diagnostik aplikasi, log sistem, dan inspeksi runtime lokal.')).toBeInTheDocument()
  })

  it('specifies role="tabpanel", tabIndex={0}, id, and matching aria-labelledby on tabpanel containers', () => {
    render(<SettingsModal {...defaultProps} />)
    const providerPanel = document.getElementById('tabpanel-provider')
    const memoryPanel = document.getElementById('tabpanel-memory')
    const libraryPanel = document.getElementById('tabpanel-library')
    const systemPanel = document.getElementById('tabpanel-system')
    const autoSavePanel = document.getElementById('tabpanel-autosave')

    expect(providerPanel).toBeInTheDocument()
    expect(providerPanel).toHaveAttribute('role', 'tabpanel')
    expect(providerPanel).toHaveAttribute('tabIndex', '0')
    expect(providerPanel).toHaveAttribute('aria-labelledby', 'tab-provider')

    expect(memoryPanel).toBeInTheDocument()
    expect(memoryPanel).toHaveAttribute('role', 'tabpanel')
    expect(memoryPanel).toHaveAttribute('tabIndex', '0')
    expect(memoryPanel).toHaveAttribute('aria-labelledby', 'tab-memory')

    expect(libraryPanel).toBeInTheDocument()
    expect(libraryPanel).toHaveAttribute('role', 'tabpanel')
    expect(libraryPanel).toHaveAttribute('tabIndex', '0')
    expect(libraryPanel).toHaveAttribute('aria-labelledby', 'tab-library')

    expect(systemPanel).toBeInTheDocument()
    expect(systemPanel).toHaveAttribute('role', 'tabpanel')
    expect(systemPanel).toHaveAttribute('tabIndex', '0')
    expect(systemPanel).toHaveAttribute('aria-labelledby', 'tab-system')

    expect(autoSavePanel).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Simpan Otomatis' })).not.toBeInTheDocument()
  })

  it('retains all tabpanel DOM nodes when switching tabs, toggling visibility strictly via hidden and display: none', () => {
    render(<SettingsModal {...defaultProps} />)
    const providerPanel = document.getElementById('tabpanel-provider')!
    const memoryPanel = document.getElementById('tabpanel-memory')!
    const libraryPanel = document.getElementById('tabpanel-library')!
    const systemPanel = document.getElementById('tabpanel-system')!

    // Provider active
    expect(providerPanel).not.toHaveAttribute('hidden')
    expect(providerPanel.style.display).not.toBe('none')
    expect(memoryPanel).toHaveAttribute('hidden')
    expect(memoryPanel.style.display).toBe('none')
    expect(libraryPanel).toHaveAttribute('hidden')
    expect(libraryPanel.style.display).toBe('none')
    expect(systemPanel).toHaveAttribute('hidden')
    expect(systemPanel.style.display).toBe('none')

    // Switch to Memory
    fireEvent.click(screen.getByRole('tab', { name: 'Memory' }))
    expect(providerPanel).toBeInTheDocument()
    expect(providerPanel).toHaveAttribute('hidden')
    expect(providerPanel.style.display).toBe('none')
    expect(memoryPanel).not.toHaveAttribute('hidden')
    expect(memoryPanel.style.display).not.toBe('none')
    expect(libraryPanel).toHaveAttribute('hidden')
    expect(libraryPanel.style.display).toBe('none')
    expect(systemPanel).toHaveAttribute('hidden')
    expect(systemPanel.style.display).toBe('none')

    // Switch to Library
    fireEvent.click(screen.getByRole('tab', { name: 'Library' }))
    expect(providerPanel).toBeInTheDocument()
    expect(memoryPanel).toBeInTheDocument()
    expect(libraryPanel).toBeInTheDocument()
    expect(systemPanel).toBeInTheDocument()
    expect(providerPanel).toHaveAttribute('hidden')
    expect(memoryPanel).toHaveAttribute('hidden')
    expect(libraryPanel).not.toHaveAttribute('hidden')
    expect(libraryPanel.style.display).not.toBe('none')
    expect(systemPanel).toHaveAttribute('hidden')
    expect(systemPanel.style.display).toBe('none')

    // Switch to Sistem
    fireEvent.click(screen.getByRole('tab', { name: 'Sistem' }))
    expect(providerPanel).toBeInTheDocument()
    expect(memoryPanel).toBeInTheDocument()
    expect(libraryPanel).toBeInTheDocument()
    expect(systemPanel).toBeInTheDocument()
    expect(providerPanel).toHaveAttribute('hidden')
    expect(providerPanel.style.display).toBe('none')
    expect(memoryPanel).toHaveAttribute('hidden')
    expect(memoryPanel.style.display).toBe('none')
    expect(libraryPanel).toHaveAttribute('hidden')
    expect(libraryPanel.style.display).toBe('none')
    expect(systemPanel).not.toHaveAttribute('hidden')
    expect(systemPanel.style.display).not.toBe('none')
  })

  it('persists uncommitted form inputs within tabpanels across tab transitions', () => {
    render(<SettingsModal {...defaultProps} />)
    const input = screen.getByTestId('provider-test-input') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'sk-uncommitted-key-123' } })
    expect(input.value).toBe('sk-uncommitted-key-123')

    // Switch to Memory tab
    fireEvent.click(screen.getByRole('tab', { name: 'Memory' }))
    expect(input).toBeInTheDocument()

    // Switch to Library tab
    fireEvent.click(screen.getByRole('tab', { name: 'Library' }))
    expect(input).toBeInTheDocument()

    // Switch back to Provider tab
    fireEvent.click(screen.getByRole('tab', { name: 'Provider' }))
    expect(input).toBeInTheDocument()
    expect(input.value).toBe('sk-uncommitted-key-123')
  })

  it('does not mark form dirty or enable save button when switching to Sistem tab', () => {
    render(<SettingsModal {...defaultProps} />)
    const saveBtn = screen.getByRole('button', { name: 'Simpan' })
    expect(saveBtn).toBeDisabled()

    // Switch to Sistem tab
    fireEvent.click(screen.getByRole('tab', { name: 'Sistem' }))
    expect(saveBtn).toBeDisabled()
  })
})
