export type NotificationLevel = 'info' | 'warning' | 'error' | 'success'

export interface ToastNotification {
  id: string
  level: NotificationLevel
  title: string
  message: string
  durationMs: number
  timestamp: number
  incidentKey?: string
  remainingMs: number
  isPaused?: boolean
  isHovered?: boolean
  isFocused?: boolean
}

export interface AddToastInput {
  id?: string
  level?: NotificationLevel
  title: string
  message: string
  durationMs?: number
  timestamp?: number
  incidentKey?: string
  remainingMs?: number
  isPaused?: boolean
  isHovered?: boolean
  isFocused?: boolean
}

export interface NotificationState {
  toasts: ToastNotification[]
}

export interface NotificationActions {
  addToast: (toast: AddToastInput) => string
  removeToast: (id: string) => void
  updateToast: (id: string, updates: Partial<ToastNotification>) => void
  pauseToast: (id: string) => void
  resumeToast: (id: string) => void
  setHovered: (id: string, isHovered: boolean) => void
  setFocused: (id: string, isFocused: boolean) => void
  clearAll: () => void
}

export type NotificationStore = NotificationState & NotificationActions
