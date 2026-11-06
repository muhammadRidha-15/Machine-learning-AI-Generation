// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNotificationStore } from '../stores/notificationStore'
import { useToastTimer } from './useToastTimer'

describe('useToastTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useNotificationStore.getState().clearAll()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('countdown 6 seconds and auto-dismisses toast', () => {
    useNotificationStore.getState().addToast({
      title: 'Auto dismiss',
      message: 'Countdown test',
      durationMs: 6000,
    })

    const toast = useNotificationStore.getState().toasts[0]
    renderHook(() => useToastTimer(toast))

    expect(useNotificationStore.getState().toasts).toHaveLength(1)

    // Advance 5990ms (still alive)
    act(() => {
      vi.advanceTimersByTime(5990)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(1)

    // Advance remaining 10ms (reaches 6000ms)
    act(() => {
      vi.advanceTimersByTime(10)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(0)
  })

  it('pauses timer on hover, freezes remaining time, and resumes when unhovered', () => {
    const id = useNotificationStore.getState().addToast({
      title: 'Hover test',
      message: 'Will pause on hover',
      durationMs: 6000,
    })

    const initialToast = useNotificationStore.getState().toasts[0]
    const { rerender } = renderHook(
      ({ t }) => useToastTimer(t),
      { initialProps: { t: initialToast } }
    )

    // Run for 2000ms
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(1)

    // Hover card
    act(() => {
      useNotificationStore.getState().setHovered(id, true)
    })
    const hoveredToast = useNotificationStore.getState().toasts[0]
    rerender({ t: hoveredToast })

    // Advance 10,000ms while hovered -> should NOT be dismissed
    act(() => {
      vi.advanceTimersByTime(10000)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(1)
    expect(useNotificationStore.getState().toasts[0].remainingMs).toBeLessThanOrEqual(4000)

    // Unhover card
    act(() => {
      useNotificationStore.getState().setHovered(id, false)
    })
    const unhoveredToast = useNotificationStore.getState().toasts[0]
    rerender({ t: unhoveredToast })

    // Advance remaining 3900ms -> still alive
    act(() => {
      vi.advanceTimersByTime(3900)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(1)

    // Advance last 100ms -> dismissed
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(0)
  })

  it('pauses timer on keyboard focus and resumes after blur', () => {
    const id = useNotificationStore.getState().addToast({
      title: 'Focus test',
      message: 'Will pause on focus',
      durationMs: 6000,
    })

    const initialToast = useNotificationStore.getState().toasts[0]
    const { rerender } = renderHook(
      ({ t }) => useToastTimer(t),
      { initialProps: { t: initialToast } }
    )

    // Run for 1500ms
    act(() => {
      vi.advanceTimersByTime(1500)
    })

    // Keyboard focus on card
    act(() => {
      useNotificationStore.getState().setFocused(id, true)
    })
    rerender({ t: useNotificationStore.getState().toasts[0] })

    // Advance 8000ms while focused
    act(() => {
      vi.advanceTimersByTime(8000)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(1)

    // Blur card
    act(() => {
      useNotificationStore.getState().setFocused(id, false)
    })
    rerender({ t: useNotificationStore.getState().toasts[0] })

    // Advance remaining 4500ms
    act(() => {
      vi.advanceTimersByTime(4500)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(0)
  })

  it('pauses timer when document is hidden and resumes when visible', () => {
    useNotificationStore.getState().addToast({
      title: 'Visibility test',
      message: 'Tab backgrounding',
      durationMs: 6000,
    })

    const toast = useNotificationStore.getState().toasts[0]
    renderHook(() => useToastTimer(toast))

    // Run 1000ms
    act(() => {
      vi.advanceTimersByTime(1000)
    })

    // Simulate tab switch / document hidden
    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })

    // Advance 10,000ms in background
    act(() => {
      vi.advanceTimersByTime(10000)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(1)

    // Tab becomes visible again
    act(() => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })

    // Advance remaining 5000ms
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(0)
  })

  it('does not reset timer from beginning on unrelated re-renders', () => {
    useNotificationStore.getState().addToast({
      title: 'No reset',
      message: 'Render test',
      durationMs: 6000,
    })

    const toast = useNotificationStore.getState().toasts[0]
    const { rerender } = renderHook(
      ({ t }) => useToastTimer(t),
      { initialProps: { t: toast } }
    )

    // Run 2500ms
    act(() => {
      vi.advanceTimersByTime(2500)
    })

    // Re-render with same unpaused toast
    rerender({ t: { ...toast } })

    // If timer was reset, advancing 3500ms would NOT dismiss it.
    // Since it was NOT reset, advancing 3500ms reaches 6000ms total and dismisses it!
    act(() => {
      vi.advanceTimersByTime(3500)
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(0)
  })
})
