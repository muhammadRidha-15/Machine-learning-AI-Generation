import { useEffect, useRef } from 'react'

export interface UseFocusTrapOptions {
  isOpen: boolean
  onClose?: () => void
  closeOnEscape?: boolean
  initialFocusRef?: React.RefObject<HTMLElement | null>
  restoreFocus?: boolean
  paused?: boolean
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const isVisible = (el: HTMLElement) => {
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false
  if (el.style.display === 'none' || el.style.visibility === 'hidden') return false
  if (el.offsetParent !== null || el.offsetWidth > 0 || el.offsetHeight > 0) return true
  return typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
    ? window.getComputedStyle(el).display !== 'none' && window.getComputedStyle(el).visibility !== 'hidden'
    : true
}

export function useFocusTrap<T extends HTMLElement = HTMLDivElement>({
  isOpen,
  onClose,
  closeOnEscape = true,
  initialFocusRef,
  restoreFocus = true,
  paused = false,
}: UseFocusTrapOptions) {
  const containerRef = useRef<T | null>(null)
  const previousActiveElementRef = useRef<HTMLElement | null>(null)
  const hasFocusedRef = useRef(false)

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return

    if (restoreFocus) {
      previousActiveElementRef.current = (document.activeElement as HTMLElement) || null
    }

    return () => {
      if (
        restoreFocus &&
        previousActiveElementRef.current &&
        typeof previousActiveElementRef.current.focus === 'function'
      ) {
        previousActiveElementRef.current.focus()
      }
    }
  }, [isOpen, restoreFocus])

  useEffect(() => {
    if (!isOpen) {
      hasFocusedRef.current = false
      return
    }
    if (paused || hasFocusedRef.current || typeof document === 'undefined') return

    const timer = requestAnimationFrame(() => {
      hasFocusedRef.current = true
      if (initialFocusRef?.current) {
        initialFocusRef.current.focus()
        return
      }

      if (containerRef.current) {
        const focusable = Array.from(
          containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter(isVisible)
        if (focusable.length > 0) {
          focusable[0].focus()
        } else {
          containerRef.current.focus()
        }
      }
    })

    return () => {
      cancelAnimationFrame(timer)
    }
  }, [isOpen, paused, initialFocusRef])

  useEffect(() => {
    if (!isOpen || paused || typeof window === 'undefined') return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscape && onClose) {
        e.stopPropagation()
        onClose()
        return
      }

      if (e.key === 'Tab' && containerRef.current) {
        const allFocusable = Array.from(
          containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter(isVisible)

        if (allFocusable.length === 0) {
          e.preventDefault()
          return
        }

        const first = allFocusable[0]
        const last = allFocusable[allFocusable.length - 1]

        if (!containerRef.current.contains(document.activeElement)) {
          e.preventDefault()
          if (e.shiftKey) {
            last.focus()
          } else {
            first.focus()
          }
          return
        }

        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === containerRef.current) {
            e.preventDefault()
            last.focus()
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault()
            first.focus()
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, paused, closeOnEscape, onClose])

  return containerRef
}
