// filepath: src/shared/hooks/useFocusTrap.test.tsx
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { useRef } from 'react'
import { useFocusTrap, UseFocusTrapOptions } from './useFocusTrap'

interface TestComponentProps extends Partial<UseFocusTrapOptions> {
  useInitialRef?: boolean
}

function TestFocusTrapComponent({
  isOpen = true,
  onClose = vi.fn(),
  closeOnEscape = true,
  restoreFocus = true,
  paused = false,
  useInitialRef = false,
}: TestComponentProps) {
  const initialBtnRef = useRef<HTMLButtonElement | null>(null)
  const containerRef = useFocusTrap<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape,
    initialFocusRef: useInitialRef ? initialBtnRef : undefined,
    restoreFocus,
    paused,
  })

  return (
    <div>
      <button data-testid="outside-button">Outside</button>
      <div ref={containerRef} data-testid="trap-container" tabIndex={-1}>
        <button data-testid="first-button">First</button>
        <button ref={useInitialRef ? initialBtnRef : undefined} data-testid="second-button">
          Second
        </button>
        <button data-testid="last-button">Last</button>
      </div>
    </div>
  )
}

describe('useFocusTrap', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('accepts paused?: boolean in UseFocusTrapOptions and traps focus when unpaused', async () => {
    render(<TestFocusTrapComponent isOpen={true} paused={false} />)

    const firstBtn = screen.getByTestId('first-button')
    const lastBtn = screen.getByTestId('last-button')

    // Focus last button and press Tab -> should wrap to first button
    lastBtn.focus()
    expect(document.activeElement).toBe(lastBtn)

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: false })
    expect(document.activeElement).toBe(firstBtn)

    // Focus first button and press Shift+Tab -> should wrap to last button
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(lastBtn)
  })

  it('suspends keydown event trapping when paused: true', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <TestFocusTrapComponent isOpen={true} paused={false} onClose={onClose} />
    )

    // When unpaused, Escape calls onClose
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    onClose.mockClear()

    // Pause the trap
    rerender(<TestFocusTrapComponent isOpen={true} paused={true} onClose={onClose} />)

    const lastBtn = screen.getByTestId('last-button')
    lastBtn.focus()

    // Tab does not wrap to first button when paused
    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    window.dispatchEvent(tabEvent)
    expect(tabEvent.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(lastBtn)

    // Escape does not invoke onClose when paused
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('resumes keydown trapping when paused transitions from true to false', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <TestFocusTrapComponent isOpen={true} paused={true} onClose={onClose} />
    )

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()

    // Unpause
    rerender(<TestFocusTrapComponent isOpen={true} paused={false} onClose={onClose} />)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('prevents focus leaking to background: pulls focus into container if activeElement outside', () => {
    render(<TestFocusTrapComponent isOpen={true} paused={false} />)

    const outsideBtn = screen.getByTestId('outside-button')
    const firstBtn = screen.getByTestId('first-button')
    const lastBtn = screen.getByTestId('last-button')

    outsideBtn.focus()
    expect(document.activeElement).toBe(outsideBtn)

    // Tab from outside redirects into first element of container
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: false })
    expect(document.activeElement).toBe(firstBtn)

    outsideBtn.focus()
    // Shift+Tab from outside redirects into last element of container
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(lastBtn)
  })

  it('restores focus to original opener element on unmount/close', () => {
    const opener = document.createElement('button')
    opener.setAttribute('data-testid', 'modal-opener')
    document.body.appendChild(opener)
    opener.focus()
    expect(document.activeElement).toBe(opener)

    const { unmount } = render(<TestFocusTrapComponent isOpen={true} restoreFocus={true} />)

    // When trap unmounts, focus restores to opener
    unmount()
    expect(document.activeElement).toBe(opener)
    document.body.removeChild(opener)
  })

  it('focuses initialFocusRef upon mount when provided', async () => {
    vi.useFakeTimers()
    render(<TestFocusTrapComponent isOpen={true} useInitialRef={true} />)

    const secondBtn = screen.getByTestId('second-button')
    act(() => {
      vi.runAllTimers()
    })

    expect(document.activeElement).toBe(secondBtn)
    vi.useRealTimers()
  })
})
