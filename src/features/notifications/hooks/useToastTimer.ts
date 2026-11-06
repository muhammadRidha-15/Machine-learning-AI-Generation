import { useEffect, useRef, useState } from 'react'
import { useNotificationStore } from '../stores/notificationStore'
import type { ToastNotification } from '../types'

export function useToastTimer(toast: ToastNotification) {
  const removeToast = useNotificationStore((s) => s.removeToast)
  const updateToast = useNotificationStore((s) => s.updateToast)

  // Subscribe to live state if present in store, fallback to prop
  const storeToast = useNotificationStore((s) =>
    s.toasts.find((t) => t.id === toast.id)
  )
  const currentToast = storeToast ?? toast

  const [isDocHidden, setIsDocHidden] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  )

  useEffect(() => {
    if (typeof document === 'undefined') return

    const handleVisibilityChange = () => {
      setIsDocHidden(document.visibilityState === 'hidden')
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  const remainingRef = useRef(currentToast.remainingMs)
  const startTimeRef = useRef<number | null>(null)

  // Keep remainingRef updated if remainingMs changed externally while paused
  useEffect(() => {
    if (startTimeRef.current === null && currentToast.remainingMs !== remainingRef.current) {
      remainingRef.current = currentToast.remainingMs
    }
  }, [currentToast.remainingMs])

  const isPaused = Boolean(
    currentToast.isPaused ||
    currentToast.isHovered ||
    currentToast.isFocused ||
    isDocHidden
  )

  useEffect(() => {
    if (remainingRef.current <= 0) {
      removeToast(currentToast.id)
      return
    }

    if (isPaused) {
      if (startTimeRef.current !== null) {
        const elapsed = Date.now() - startTimeRef.current
        remainingRef.current = Math.max(0, remainingRef.current - elapsed)
        startTimeRef.current = null
        updateToast(currentToast.id, { remainingMs: remainingRef.current })
      }
      return
    }

    // Active timer running
    startTimeRef.current = Date.now()
    const timer = setTimeout(() => {
      remainingRef.current = 0
      updateToast(currentToast.id, { remainingMs: 0 })
      removeToast(currentToast.id)
    }, remainingRef.current)

    return () => {
      clearTimeout(timer)
      if (startTimeRef.current !== null) {
        const elapsed = Date.now() - startTimeRef.current
        remainingRef.current = Math.max(0, remainingRef.current - elapsed)
        startTimeRef.current = null
        updateToast(currentToast.id, { remainingMs: remainingRef.current })
      }
    }
  }, [isPaused, currentToast.id, removeToast, updateToast])

  return {
    remainingMs: remainingRef.current,
    isPaused,
  }
}
