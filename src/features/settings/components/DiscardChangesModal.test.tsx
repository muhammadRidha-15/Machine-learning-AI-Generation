// filepath: src/features/settings/components/DiscardChangesModal.test.tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { DiscardChangesModal } from './DiscardChangesModal'

describe('DiscardChangesModal', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders an accessible alertdialog with title, description, and actions when isOpen is true', () => {
    render(
      <DiscardChangesModal
        isOpen={true}
        onContinueEditing={vi.fn()}
        onDiscard={vi.fn()}
      />
    )

    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-modal', 'true')

    expect(screen.getByText('Perubahan Belum Disimpan')).toBeInTheDocument()
    expect(
      screen.getByText(/perubahan yang belum disimpan/i)
    ).toBeInTheDocument()

    const continueBtn = screen.getByRole('button', { name: /lanjutkan mengedit/i })
    const discardBtn = screen.getByRole('button', { name: /buang perubahan/i })

    expect(continueBtn).toBeInTheDocument()
    expect(discardBtn).toBeInTheDocument()
  })

  it('does not render when isOpen is false', () => {
    render(
      <DiscardChangesModal
        isOpen={false}
        onContinueEditing={vi.fn()}
        onDiscard={vi.fn()}
      />
    )

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('activates its own focus trap on mount and traps focus within its buttons', () => {
    render(
      <div>
        <button data-testid="background-element">Background</button>
        <DiscardChangesModal
          isOpen={true}
          onContinueEditing={vi.fn()}
          onDiscard={vi.fn()}
        />
      </div>
    )

    const continueBtn = screen.getByRole('button', { name: /lanjutkan mengedit/i })
    const discardBtn = screen.getByRole('button', { name: /buang perubahan/i })
    const backgroundEl = screen.getByTestId('background-element')

    // Discard is last button, Tab wraps to continueBtn
    discardBtn.focus()
    expect(document.activeElement).toBe(discardBtn)
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: false })
    expect(document.activeElement).toBe(continueBtn)

    // Shift+Tab from continueBtn wraps to discardBtn
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(discardBtn)

    // Tab from outside background element redirects into modal
    backgroundEl.focus()
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: false })
    expect(document.activeElement).toBe(continueBtn)
  })

  it('invokes onContinueEditing when "Lanjutkan Mengedit" is clicked', () => {
    const onContinue = vi.fn()
    const onDiscard = vi.fn()

    render(
      <DiscardChangesModal
        isOpen={true}
        onContinueEditing={onContinue}
        onDiscard={onDiscard}
      />
    )

    const continueBtn = screen.getByRole('button', { name: /lanjutkan mengedit/i })
    fireEvent.click(continueBtn)

    expect(onContinue).toHaveBeenCalledTimes(1)
    expect(onDiscard).not.toHaveBeenCalled()
  })

  it('invokes onDiscard when "Buang Perubahan" is clicked', () => {
    const onContinue = vi.fn()
    const onDiscard = vi.fn()

    render(
      <DiscardChangesModal
        isOpen={true}
        onContinueEditing={onContinue}
        onDiscard={onDiscard}
      />
    )

    const discardBtn = screen.getByRole('button', { name: /buang perubahan/i })
    fireEvent.click(discardBtn)

    expect(onDiscard).toHaveBeenCalledTimes(1)
    expect(onContinue).not.toHaveBeenCalled()
  })

  it('invokes onContinueEditing when Escape key is pressed', () => {
    const onContinue = vi.fn()
    render(
      <DiscardChangesModal
        isOpen={true}
        onContinueEditing={onContinue}
        onDiscard={vi.fn()}
      />
    )

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onContinue).toHaveBeenCalledTimes(1)
  })
})
