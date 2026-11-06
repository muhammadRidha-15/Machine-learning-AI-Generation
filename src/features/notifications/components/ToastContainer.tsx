import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useActiveModalDialog } from '../../../shared/components/ui'
import { useNotificationStore } from '../stores/notificationStore'
import { ToastCard } from './ToastCard'

export function ToastContainer() {
  const toasts = useNotificationStore((s) => s.toasts)
  const activeModalDialog = useActiveModalDialog()
  const [mounted, setMounted] = useState(false)

  const [politeAnnouncement, setPoliteAnnouncement] = useState('')
  const [assertiveAnnouncement, setAssertiveAnnouncement] = useState('')
  const lastAnnouncedIdRef = useRef<string | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  // Announce new toast once without flooding
  useEffect(() => {
    if (toasts.length === 0) return

    const newestToast = toasts[0]
    if (newestToast.id !== lastAnnouncedIdRef.current) {
      lastAnnouncedIdRef.current = newestToast.id
      const message = `${newestToast.title}: ${newestToast.message}`
      if (newestToast.level === 'error') {
        setAssertiveAnnouncement(message)
      } else {
        setPoliteAnnouncement(message)
      }
    }
  }, [toasts])

  if (!mounted || typeof document === 'undefined') {
    return null
  }

  const targetContainer = activeModalDialog ?? document.body

  return createPortal(
    <div
      className="fixed top-4 right-4 z-50 pointer-events-none flex flex-col items-end w-80 sm:w-96 max-w-[calc(100vw-2rem)]"
      data-testid="toast-container"
    >
      {/* Live regions for screen reader announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {politeAnnouncement}
      </div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {assertiveAnnouncement}
      </div>

      {/* Stacked cards area */}
      <div className="relative w-full h-28">
        {toasts.map((toast, index) => (
          <ToastCard key={toast.id} toast={toast} index={index} />
        ))}
      </div>
    </div>,
    targetContainer
  )
}
