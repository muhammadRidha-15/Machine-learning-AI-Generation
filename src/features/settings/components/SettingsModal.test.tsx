// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

// Mock tauri invoke
vi.mock('../../../shared/utils/tauri', () => ({
  tauriInvoke: vi.fn().mockResolvedValue('9router'),
}))

// Mock child components
vi.mock('./MemorySettingsSection', () => ({
  MemorySettingsSection: () => <div data-testid="memory-section">Memory</div>,
}))

vi.mock('./ProviderTabPanel', () => ({
  ProviderTabPanel: () => <div data-testid="provider-panel">Provider</div>,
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
})
