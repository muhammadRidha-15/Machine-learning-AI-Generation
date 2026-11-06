import { beforeEach, describe, expect, it } from 'vitest'
import {
  evictOldestEligible,
  MAX_TOASTS,
  useNotificationStore,
} from './notificationStore'

describe('notificationStore', () => {
  beforeEach(() => {
    useNotificationStore.getState().clearAll()
  })

  it('initializes with empty toasts array', () => {
    expect(useNotificationStore.getState().toasts).toEqual([])
  })

  it('adds toast with default properties and returns id', () => {
    const id = useNotificationStore.getState().addToast({
      title: 'Info Notice',
      message: 'System running smoothly',
    })

    const toasts = useNotificationStore.getState().toasts
    expect(toasts).toHaveLength(1)
    expect(toasts[0].id).toBe(id)
    expect(toasts[0].level).toBe('info')
    expect(toasts[0].durationMs).toBe(6000)
    expect(toasts[0].remainingMs).toBe(6000)
    expect(toasts[0].isPaused).toBe(false)
    expect(toasts[0].isHovered).toBe(false)
    expect(toasts[0].isFocused).toBe(false)
  })

  it('removes toast by id', () => {
    const id = useNotificationStore.getState().addToast({
      title: 'To remove',
      message: 'Will be deleted',
    })
    expect(useNotificationStore.getState().toasts).toHaveLength(1)

    useNotificationStore.getState().removeToast(id)
    expect(useNotificationStore.getState().toasts).toHaveLength(0)
  })

  it('updates toast properties via updateToast', () => {
    const id = useNotificationStore.getState().addToast({
      title: 'Original',
      message: 'Before update',
    })

    useNotificationStore.getState().updateToast(id, {
      title: 'Updated Title',
      remainingMs: 3000,
    })

    const toast = useNotificationStore.getState().toasts.find((t) => t.id === id)
    expect(toast?.title).toBe('Updated Title')
    expect(toast?.remainingMs).toBe(3000)
  })

  it('handles pauseToast and resumeToast', () => {
    const id = useNotificationStore.getState().addToast({
      title: 'Timer test',
      message: 'Pause resume',
    })

    useNotificationStore.getState().pauseToast(id)
    expect(useNotificationStore.getState().toasts[0].isPaused).toBe(true)

    useNotificationStore.getState().resumeToast(id)
    expect(useNotificationStore.getState().toasts[0].isPaused).toBe(false)
  })

  it('handles setHovered and setFocused', () => {
    const id = useNotificationStore.getState().addToast({
      title: 'Interaction',
      message: 'Hover focus',
    })

    useNotificationStore.getState().setHovered(id, true)
    expect(useNotificationStore.getState().toasts[0].isHovered).toBe(true)

    useNotificationStore.getState().setFocused(id, true)
    expect(useNotificationStore.getState().toasts[0].isFocused).toBe(true)

    useNotificationStore.getState().setHovered(id, false)
    expect(useNotificationStore.getState().toasts[0].isHovered).toBe(false)

    useNotificationStore.getState().setFocused(id, false)
    expect(useNotificationStore.getState().toasts[0].isFocused).toBe(false)
  })

  it('eviction: fixture A, B, C then D proves D appears in front, oldest A evicted, count never exceeds 3', () => {
    const store = useNotificationStore.getState()

    store.addToast({
      id: 'toast-A',
      title: 'Toast A',
      message: 'First',
      timestamp: 1000,
    })

    store.addToast({
      id: 'toast-B',
      title: 'Toast B',
      message: 'Second',
      timestamp: 2000,
    })

    store.addToast({
      id: 'toast-C',
      title: 'Toast C',
      message: 'Third',
      timestamp: 3000,
    })

    let current = useNotificationStore.getState().toasts
    expect(current).toHaveLength(MAX_TOASTS)
    expect(current.map((t) => t.id)).toEqual(['toast-C', 'toast-B', 'toast-A'])

    // Add D
    store.addToast({
      id: 'toast-D',
      title: 'Toast D',
      message: 'Fourth',
      timestamp: 4000,
    })

    current = useNotificationStore.getState().toasts
    expect(current).toHaveLength(MAX_TOASTS)
    // D is immediately in front slot (index 0)
    expect(current[0].id).toBe('toast-D')
    // Oldest A was evicted, C and B remain
    expect(current.map((t) => t.id)).toEqual(['toast-D', 'toast-C', 'toast-B'])
    expect(current.find((t) => t.id === 'toast-A')).toBeUndefined()
  })

  it('protection: hovered card is protected from eviction', () => {
    const store = useNotificationStore.getState()

    store.addToast({
      id: 'toast-A',
      title: 'Toast A',
      message: 'Oldest',
      timestamp: 1000,
    })
    store.addToast({
      id: 'toast-B',
      title: 'Toast B',
      message: 'Middle',
      timestamp: 2000,
    })
    store.addToast({
      id: 'toast-C',
      title: 'Toast C',
      message: 'Newest',
      timestamp: 3000,
    })

    // User is hovering toast-A (the oldest)
    store.setHovered('toast-A', true)

    // Add toast-D
    store.addToast({
      id: 'toast-D',
      title: 'Toast D',
      message: 'Incoming',
      timestamp: 4000,
    })

    const current = useNotificationStore.getState().toasts
    expect(current).toHaveLength(3)
    expect(current[0].id).toBe('toast-D')
    // toast-A is protected because it was hovered!
    expect(current.find((t) => t.id === 'toast-A')).toBeDefined()
    // toast-B was the oldest eligible, so it was evicted
    expect(current.find((t) => t.id === 'toast-B')).toBeUndefined()
    expect(current.find((t) => t.id === 'toast-C')).toBeDefined()
  })

  it('protection: keyboard focused card is protected from eviction', () => {
    const store = useNotificationStore.getState()

    store.addToast({
      id: 'toast-A',
      title: 'Toast A',
      message: 'Oldest',
      timestamp: 1000,
    })
    store.addToast({
      id: 'toast-B',
      title: 'Toast B',
      message: 'Middle',
      timestamp: 2000,
    })
    store.addToast({
      id: 'toast-C',
      title: 'Toast C',
      message: 'Newest',
      timestamp: 3000,
    })

    // User is focusing toast-A with keyboard
    store.setFocused('toast-A', true)

    // Add toast-D
    store.addToast({
      id: 'toast-D',
      title: 'Toast D',
      message: 'Incoming',
      timestamp: 4000,
    })

    const current = useNotificationStore.getState().toasts
    expect(current).toHaveLength(3)
    expect(current[0].id).toBe('toast-D')
    // toast-A is protected!
    expect(current.find((t) => t.id === 'toast-A')).toBeDefined()
    // toast-B was evicted
    expect(current.find((t) => t.id === 'toast-B')).toBeUndefined()
  })

  it('protection: when 1 card is hovered and 1 card is focused, both are protected and 3rd card is evicted', () => {
    const store = useNotificationStore.getState()

    store.addToast({
      id: 'toast-A',
      title: 'Toast A',
      message: 'Oldest',
      timestamp: 1000,
    })
    store.addToast({
      id: 'toast-B',
      title: 'Toast B',
      message: 'Middle',
      timestamp: 2000,
    })
    store.addToast({
      id: 'toast-C',
      title: 'Toast C',
      message: 'Newest',
      timestamp: 3000,
    })

    // toast-A hovered, toast-B focused
    store.setHovered('toast-A', true)
    store.setFocused('toast-B', true)

    // Add toast-D
    store.addToast({
      id: 'toast-D',
      title: 'Toast D',
      message: 'Incoming',
      timestamp: 4000,
    })

    const current = useNotificationStore.getState().toasts
    expect(current).toHaveLength(3)
    expect(current[0].id).toBe('toast-D')
    // A and B protected, C is evicted
    expect(current.find((t) => t.id === 'toast-A')).toBeDefined()
    expect(current.find((t) => t.id === 'toast-B')).toBeDefined()
    expect(current.find((t) => t.id === 'toast-C')).toBeUndefined()
  })

  it('evictOldestEligible protects at most 1 hovered and 1 focused card', () => {
    const toasts = [
      {
        id: '1',
        level: 'info' as const,
        title: '1',
        message: '1',
        durationMs: 6000,
        remainingMs: 6000,
        timestamp: 100,
        isHovered: true,
      },
      {
        id: '2',
        level: 'info' as const,
        title: '2',
        message: '2',
        durationMs: 6000,
        remainingMs: 6000,
        timestamp: 200,
        isHovered: true,
      },
      {
        id: '3',
        level: 'info' as const,
        title: '3',
        message: '3',
        durationMs: 6000,
        remainingMs: 6000,
        timestamp: 300,
        isHovered: true,
      },
    ]

    // Only newest hovered (id: '3') should be protected, oldest un-protected (id: '1') evicted
    const result = evictOldestEligible(toasts)
    expect(result).toHaveLength(2)
    expect(result.map((t) => t.id)).toEqual(['2', '3'])
  })
})
