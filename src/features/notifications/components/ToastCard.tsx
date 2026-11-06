import React from 'react'
import {
  LuCircleAlert,
  LuCircleCheck,
  LuInfo,
  LuTriangleAlert,
  LuX,
} from 'react-icons/lu'
import { Button, Card } from '../../../shared/components/ui'
import { useToastTimer } from '../hooks/useToastTimer'
import { useNotificationStore } from '../stores/notificationStore'
import type { ToastNotification } from '../types'

export interface ToastCardProps {
  toast: ToastNotification
  index: number
  onClose?: (id: string) => void
}

const stackClasses = [
  'translate-y-0 scale-100 opacity-100',
  'translate-y-3 scale-95 opacity-95',
  'translate-y-6 scale-90 opacity-90',
]

const baseZIndices = ['z-30', 'z-20', 'z-10']

const icons = {
  info: <LuInfo className="h-5 w-5 text-info shrink-0 mt-0.5" aria-hidden="true" />,
  warning: <LuTriangleAlert className="h-5 w-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />,
  error: <LuCircleAlert className="h-5 w-5 text-error shrink-0 mt-0.5" aria-hidden="true" />,
  success: <LuCircleCheck className="h-5 w-5 text-success shrink-0 mt-0.5" aria-hidden="true" />,
}

export function ToastCard({ toast, index, onClose }: ToastCardProps) {
  const removeToast = useNotificationStore((s) => s.removeToast)
  const setHovered = useNotificationStore((s) => s.setHovered)
  const setFocused = useNotificationStore((s) => s.setFocused)

  useToastTimer(toast)

  const handleClose = (e?: React.MouseEvent) => {
    e?.stopPropagation()
    removeToast(toast.id)
    onClose?.(toast.id)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.nativeEvent?.stopImmediatePropagation?.()
      removeToast(toast.id)
      onClose?.(toast.id)
    }
  }

  const handleMouseEnter = () => setHovered(toast.id, true)
  const handleMouseLeave = () => setHovered(toast.id, false)
  const handleFocus = () => setFocused(toast.id, true)
  const handleBlur = () => setFocused(toast.id, false)

  // Focus takes priority over hover, followed by base stack index
  const elevationClass = toast.isFocused
    ? 'z-50'
    : toast.isHovered
    ? 'z-40'
    : baseZIndices[index] ?? 'z-10'

  return (
    <Card
      tabIndex={0}
      role="alert"
      aria-atomic="true"
      className={`absolute top-0 right-0 w-full pointer-events-auto flex items-start gap-3 p-3.5 shadow-xl border border-border bg-surface origin-top transition-all duration-200 motion-reduce:transition-none focus-within:z-50 hover:z-40 ${
        stackClasses[index] ?? stackClasses[2]
      } ${elevationClass}`.trim()}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      data-testid={`toast-card-${toast.id}`}
      data-level={toast.level}
      data-index={index}
    >
      {icons[toast.level]}

      <div className="flex-1 min-w-0 pr-1">
        <div className="text-sm font-semibold text-text-primary leading-tight truncate">
          {toast.title}
        </div>
        <div className="text-xs text-text-secondary mt-1 leading-snug break-words">
          {toast.message}
        </div>
      </div>

      <Button
        variant="ghost"
        size="xs"
        aria-label="Tutup notifikasi"
        onClick={handleClose}
        className="text-text-tertiary hover:text-text-primary p-1 h-auto ml-auto shrink-0"
      >
        <LuX className="h-4 w-4" aria-hidden="true" />
      </Button>
    </Card>
  )
}
