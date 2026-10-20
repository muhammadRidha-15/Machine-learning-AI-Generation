// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, act } from '@testing-library/react'
import { renderHook } from '@testing-library/react'
import { useMediaQuery } from './useMediaQuery'

// --- useMediaQuery tests ---

function createMockMatchMedia(initialMatch: boolean) {
  let listener: ((e: MediaQueryListEvent) => void) | null = null
  const mql = {
    matches: initialMatch,
    media: '',
    addEventListener: vi.fn((_: string, cb: (e: MediaQueryListEvent) => void) => {
      listener = cb
    }),
    removeEventListener: vi.fn(),
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchChange: (matches: boolean) => {
      mql.matches = matches
      listener?.({ matches } as MediaQueryListEvent)
    },
  }
  return mql
}

describe('useMediaQuery', () => {
  let originalMatchMedia: typeof window.matchMedia

  beforeEach(() => {
    originalMatchMedia = window.matchMedia
  })

  afterEach(() => {
    window.matchMedia = originalMatchMedia
    cleanup()
  })

  it('returns initial match state', () => {
    const mql = createMockMatchMedia(true)
    window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList)

    const { result } = renderHook(() => useMediaQuery('(max-width: 999px)'))
    expect(result.current).toBe(true)
    expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 999px)')
  })

  it('returns false when query does not match', () => {
    const mql = createMockMatchMedia(false)
    window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList)

    const { result } = renderHook(() => useMediaQuery('(max-width: 999px)'))
    expect(result.current).toBe(false)
  })

  it('updates when media query changes', () => {
    const mql = createMockMatchMedia(false)
    window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList)

    const { result } = renderHook(() => useMediaQuery('(max-width: 999px)'))
    expect(result.current).toBe(false)

    act(() => mql.dispatchChange(true))
    expect(result.current).toBe(true)
  })

  it('cleans up listener on unmount', () => {
    const mql = createMockMatchMedia(false)
    window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList)

    const { unmount } = renderHook(() => useMediaQuery('(max-width: 999px)'))
    unmount()
    expect(mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
  })

  it('accepts any arbitrary query string', () => {
    const mql = createMockMatchMedia(true)
    window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList)

    const { result } = renderHook(() =>
      useMediaQuery('(max-width: 999px), (max-height: 639px)')
    )
    expect(result.current).toBe(true)
    expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 999px), (max-height: 639px)')
  })
})
