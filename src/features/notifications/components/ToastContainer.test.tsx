// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Modal } from '../../../shared/components/ui/Modal'
import { useNotificationStore } from '../stores/notificationStore'
import { ToastContainer } from './ToastContainer'

describe('ToastContainer and ToastCard', () => {
  beforeEach(() => {
    useNotificationStore.getState().clearAll()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders stacked notification cards with proper visual classes and newest on top', () => {
    const store = useNotificationStore.getState()
    store.addToast({
      id: 'toast-1',
      level: 'info',
      title: 'Info Title',
      message: 'Info message body',
      timestamp: 1000,
    })
    store.addToast({
      id: 'toast-2',
      level: 'warning',
      title: 'Warning Title',
      message: 'Warning message body',
      timestamp: 2000,
    })

    render(<ToastContainer />)

    const container = screen.getByTestId('toast-container')
    expect(container).toBeInTheDocument()

    const card2 = screen.getByTestId('toast-card-toast-2')
    const card1 = screen.getByTestId('toast-card-toast-1')

    // toast-2 is newest -> index 0 (front slot)
    expect(card2).toHaveAttribute('data-index', '0')
    expect(card2.className).toContain('translate-y-0')
    expect(card2.className).toContain('z-30')

    // toast-1 is older -> index 1
    expect(card1).toHaveAttribute('data-index', '1')
    expect(card1.className).toContain('translate-y-3')
    expect(card1.className).toContain('z-20')
  })

  it('elevates card on hover without altering coordinates', () => {
    const store = useNotificationStore.getState()
    store.addToast({
      id: 'toast-1',
      title: 'Card 1',
      message: 'Msg 1',
      timestamp: 1000,
    })
    store.addToast({
      id: 'toast-2',
      title: 'Card 2',
      message: 'Msg 2',
      timestamp: 2000,
    })

    render(<ToastContainer />)

    const card1 = screen.getByTestId('toast-card-toast-1')
    expect(card1).toHaveAttribute('data-index', '1')
    expect(card1.className).toContain('translate-y-3')
    expect(card1.className).toContain('z-20')

    // Mouse enter card 1
    fireEvent.mouseEnter(card1)
    expect(useNotificationStore.getState().toasts.find((t) => t.id === 'toast-1')?.isHovered).toBe(true)

    // Elevation raises z-index to z-40 while keeping translate-y-3
    expect(card1.className).toContain('z-40')
    expect(card1.className).toContain('translate-y-3')

    // Mouse leave
    fireEvent.mouseLeave(card1)
    expect(useNotificationStore.getState().toasts.find((t) => t.id === 'toast-1')?.isHovered).toBe(false)
  })

  it('gives keyboard focus higher elevation priority (z-50) over hover (z-40)', () => {
    const store = useNotificationStore.getState()
    store.addToast({
      id: 'toast-1',
      title: 'Card 1',
      message: 'Msg 1',
      timestamp: 1000,
    })

    render(<ToastContainer />)

    const card1 = screen.getByTestId('toast-card-toast-1')

    // Focus card
    fireEvent.focus(card1)
    expect(card1.className).toContain('z-50')

    // Even if hovered, focus priority maintains z-50
    fireEvent.mouseEnter(card1)
    expect(card1.className).toContain('z-50')
  })

  it('dismisses notification card on manual close button click', () => {
    const store = useNotificationStore.getState()
    store.addToast({
      id: 'toast-manual',
      title: 'Dismiss me',
      message: 'Click X to dismiss',
    })

    render(<ToastContainer />)

    expect(screen.getByText('Dismiss me')).toBeInTheDocument()

    const closeBtn = screen.getByRole('button', { name: 'Tutup notifikasi' })
    fireEvent.click(closeBtn)

    expect(useNotificationStore.getState().toasts).toHaveLength(0)
    expect(screen.queryByText('Dismiss me')).not.toBeInTheDocument()
  })

  it('isolates Escape keydown via stopPropagation and closes notification without closing modal backdrop', () => {
    const onModalClose = vi.fn()

    function ModalWithToastTest() {
      const [isOpen, setIsOpen] = useState(true)

      return (
        <div>
          <Modal.Root isOpen={isOpen} onClose={() => { setIsOpen(false); onModalClose(); }}>
            <Modal.Header>
              <Modal.Title>Active Dialog</Modal.Title>
            </Modal.Header>
            <Modal.Body>
              <p>Inside dialog</p>
            </Modal.Body>
          </Modal.Root>
          <ToastContainer />
        </div>
      )
    }

    useNotificationStore.getState().addToast({
      id: 'toast-escape',
      title: 'Escape test',
      message: 'Pressing escape should only close this toast',
    })

    render(<ModalWithToastTest />)

    // Modal dialog is present
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    // Toast is rendered inside active modal dialog portal!
    const toastCard = screen.getByTestId('toast-card-toast-escape')
    expect(toastCard).toBeInTheDocument()
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(toastCard)).toBe(true)

    // Focus toast card and press Escape
    const stopPropagationSpy = vi.fn()
    const stopImmediatePropagationSpy = vi.fn()

    fireEvent.keyDown(toastCard, {
      key: 'Escape',
      stopPropagation: stopPropagationSpy,
      nativeEvent: { stopImmediatePropagation: stopImmediatePropagationSpy },
    })

    // Toast is dismissed
    expect(useNotificationStore.getState().toasts).toHaveLength(0)

    // Modal was NOT closed!
    expect(onModalClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('portals into document.body when no modal is open', () => {
    useNotificationStore.getState().addToast({
      id: 'toast-body',
      title: 'Body Portal',
      message: 'Direct in body',
    })

    render(<ToastContainer />)

    const container = screen.getByTestId('toast-container')
    expect(container.parentElement).toBe(document.body)
  })

  it('announces live regions politely for info/warning/success and assertively for error', () => {
    const { rerender } = render(<ToastContainer />)

    // Add info
    act(() => {
      useNotificationStore.getState().addToast({
        id: 'toast-info',
        level: 'info',
        title: 'Info Alert',
        message: 'Polite announcement',
      })
    })
    rerender(<ToastContainer />)

    const politeRegion = screen.getByText('Info Alert: Polite announcement')
    expect(politeRegion).toHaveAttribute('aria-live', 'polite')

    // Add error
    act(() => {
      useNotificationStore.getState().addToast({
        id: 'toast-err',
        level: 'error',
        title: 'Critical Failure',
        message: 'Assertive announcement',
      })
    })
    rerender(<ToastContainer />)

    const assertiveRegion = screen.getByText('Critical Failure: Assertive announcement')
    expect(assertiveRegion).toHaveAttribute('aria-live', 'assertive')
  })
})
