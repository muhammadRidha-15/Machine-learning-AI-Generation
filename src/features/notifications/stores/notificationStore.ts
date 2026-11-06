import { create } from 'zustand'
import type { AddToastInput, NotificationStore, ToastNotification } from '../types'

export const MAX_TOASTS = 3
export const DEFAULT_DURATION_MS = 6000

let idCounter = 0
export function generateToastId(): string {
  idCounter += 1
  return `toast-${Date.now()}-${idCounter}`
}

/**
 * Evict the oldest eligible toast when store capacity (MAX_TOASTS = 3) is reached.
 * Protective rule: Protect at most 1 hovered toast and 1 focused toast.
 * Any un-protected toast is eligible; the oldest among them is evicted.
 */
export function evictOldestEligible(toasts: ToastNotification[]): ToastNotification[] {
  if (toasts.length < MAX_TOASTS) {
    return toasts
  }

  // Find protected hovered toast (at most 1, newest hovered)
  const hoveredToasts = toasts.filter((t) => t.isHovered)
  const protectedHoverId =
    hoveredToasts.length > 0
      ? hoveredToasts.reduce((latest, t) => (t.timestamp > latest.timestamp ? t : latest)).id
      : null

  // Find protected focused toast (at most 1, newest focused)
  const focusedToasts = toasts.filter((t) => t.isFocused)
  const protectedFocusId =
    focusedToasts.length > 0
      ? focusedToasts.reduce((latest, t) => (t.timestamp > latest.timestamp ? t : latest)).id
      : null

  // Eligible toasts are not protected by hover and not protected by focus
  const eligible = toasts.filter(
    (t) => t.id !== protectedHoverId && t.id !== protectedFocusId
  )

  if (eligible.length === 0) {
    // Defensive fallback if all protected: evict oldest
    const oldest = toasts.reduce((old, t) => (t.timestamp < old.timestamp ? t : old))
    return toasts.filter((t) => t.id !== oldest.id)
  }

  // Evict the oldest eligible toast (smallest timestamp)
  const oldestEligible = eligible.reduce((old, t) => (t.timestamp < old.timestamp ? t : old))
  return toasts.filter((t) => t.id !== oldestEligible.id)
}

export const useNotificationStore = create<NotificationStore>()((set) => ({
  toasts: [],

  addToast: (input: AddToastInput) => {
    const id = input.id ?? generateToastId()
    const durationMs = input.durationMs ?? DEFAULT_DURATION_MS
    const newToast: ToastNotification = {
      id,
      level: input.level ?? 'info',
      title: input.title,
      message: input.message,
      durationMs,
      timestamp: input.timestamp ?? Date.now(),
      incidentKey: input.incidentKey,
      remainingMs: input.remainingMs ?? durationMs,
      isPaused: input.isPaused ?? false,
      isHovered: input.isHovered ?? false,
      isFocused: input.isFocused ?? false,
    }

    set((state) => {
      let currentToasts = state.toasts
      while (currentToasts.length >= MAX_TOASTS) {
        currentToasts = evictOldestEligible(currentToasts)
      }
      return {
        toasts: [newToast, ...currentToasts],
      }
    })

    return id
  },

  removeToast: (id: string) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  updateToast: (id: string, updates: Partial<ToastNotification>) =>
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, ...updates } : t)),
    })),

  pauseToast: (id: string) =>
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, isPaused: true } : t)),
    })),

  resumeToast: (id: string) =>
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, isPaused: false } : t)),
    })),

  setHovered: (id: string, isHovered: boolean) =>
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, isHovered } : t)),
    })),

  setFocused: (id: string, isFocused: boolean) =>
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, isFocused } : t)),
    })),

  clearAll: () => set({ toasts: [] }),
}))
