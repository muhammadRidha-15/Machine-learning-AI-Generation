// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import {
  IncidentManager,
  createIncidentKey,
  mapAiFailureToToast,
  mapFallbackToToast,
  handleDiagnosticsEvent,
  handleOffline,
  handleOnline,
  initNotificationTriggers,
  resetNotificationTriggersForTests,
  COOLDOWN_MS,
  MAX_INCIDENT_CACHE,
} from './notificationTriggers'
import { useNotificationStore } from '../stores/notificationStore'
import type { DiagnosticsUiEvent } from '../../../shared/types/diagnostics'

describe('notificationTriggers & IncidentManager', () => {
  beforeEach(() => {
    useNotificationStore.getState().clearAll()
    resetNotificationTriggersForTests()
    vi.clearAllMocks()
  })

  afterEach(() => {
    useNotificationStore.getState().clearAll()
  })

  describe('Deduplication Key', () => {
    it('creates structured key with window, source, provider, causeCategory and configRevision', () => {
      const key = createIncidentKey({
        window: 'main',
        source: 'ai',
        provider: 'openai',
        causeCategory: 'timeout',
        configRevision: 'v1',
      })
      expect(key).toBe('main:ai:openai:timeout:v1')
    })

    it('uses sensible defaults when optional parameters are omitted', () => {
      const key = createIncidentKey({
        source: 'network',
      })
      expect(key).toBe('main:network:none:unknown:default')
    })
  })

  describe('AI Failure Mapping to Safe Copy', () => {
    it('maps timeout error to timeout copy', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        cause_category: 'timeout',
      }
      const toast = mapAiFailureToToast(event)
      expect(toast.level).toBe('error')
      expect(toast.message).toBe('Permintaan AI melewati batas waktu')
      expect(toast.causeCategory).toBe('timeout')
    })

    it('maps rate_limited to rate limit copy', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        error_code: 'rate_limited',
      }
      const toast = mapAiFailureToToast(event)
      expect(toast.level).toBe('error')
      expect(toast.message).toBe('Terlalu banyak permintaan, coba lagi nanti')
      expect(toast.causeCategory).toBe('rate_limited')
    })

    it('maps quota_exceeded to quota copy without revealing tokens or balances', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        cause_category: 'quota',
        error_code: 'quota_exceeded',
      }
      const toast = mapAiFailureToToast(event)
      expect(toast.level).toBe('error')
      expect(toast.message).toBe('Kuota penggunaan provider telah habis')
      expect(toast.causeCategory).toBe('quota')
    })

    it('distinguishes authentication from forbidden/permission errors', () => {
      const authEvent: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        cause_category: 'authentication',
        error_code: 'authentication',
      }
      const authToast = mapAiFailureToToast(authEvent)
      expect(authToast.message).toBe('Autentikasi provider gagal. Periksa API key di Pengaturan.')

      const forbiddenEvent: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e2',
        request_id: 'r2',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        error_code: 'forbidden',
      }
      const forbiddenToast = mapAiFailureToToast(forbiddenEvent)
      expect(forbiddenToast.message).toBe('Akses provider ditolak. Periksa izin akun Anda.')
    })

    it('maps network failure to provider connection copy when online', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        cause_category: 'network',
      }
      const toast = mapAiFailureToToast(event)
      expect(toast.message).toBe('Koneksi ke provider gagal')
    })

    it('maps not_configured to provider settings guidance', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        error_code: 'not_configured' as any,
      }
      const toast = mapAiFailureToToast(event)
      expect(toast.level).toBe('warning')
      expect(toast.message).toBe('Belum ada provider yang dikonfigurasi. Atur provider di Pengaturan.')
    })

    it('maps mixed causes across attempts to neutral general message', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e3',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
      }
      const attempts: DiagnosticsUiEvent[] = [
        {
          schema_version: 1,
          event_id: 'e1',
          request_id: 'r1',
          origin_window_id: 'main',
          operation: 'chat',
          phase: 'attempt',
          outcome: 'failed',
          cause_category: 'timeout',
          provider: 'openai',
        },
        {
          schema_version: 1,
          event_id: 'e2',
          request_id: 'r1',
          origin_window_id: 'main',
          operation: 'chat',
          phase: 'attempt',
          outcome: 'failed',
          cause_category: 'network',
          provider: 'deepseek',
        },
      ]
      const toast = mapAiFailureToToast(event, attempts)
      expect(toast.level).toBe('error')
      expect(toast.message).toBe('AI belum dapat memproses permintaan. Coba lagi atau periksa pengaturan provider.')
      expect(toast.causeCategory).toBe('mixed')
    })
  })

  describe('Fallback Success Handling', () => {
    it('shows info toast on fallback success and never shows AI error toast', () => {
      const attemptEvent: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'req-fb-1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'attempt',
        outcome: 'failed',
        cause_category: 'timeout',
        provider: 'openai',
      }
      const terminalSuccess: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e2',
        request_id: 'req-fb-1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'success',
        fallback_used: true,
        provider: 'deepseek',
      }

      handleDiagnosticsEvent(attemptEvent)
      // Attempt should not trigger any toast
      expect(useNotificationStore.getState().toasts).toHaveLength(0)

      handleDiagnosticsEvent(terminalSuccess)
      const toasts = useNotificationStore.getState().toasts
      expect(toasts).toHaveLength(1)
      expect(toasts[0].level).toBe('info')
      expect(toasts[0].title).toBe('Provider Cadangan')
      expect(toasts[0].message).toBe('Jawaban tersedia melalui provider cadangan')
      expect(toasts[0].message).not.toContain('gagal')
    })

    it('indicates primary quota exhaustion when primary attempt had quota error and fallback succeeds', () => {
      const attemptEvent: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'req-fb-2',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'attempt',
        outcome: 'failed',
        cause_category: 'quota',
        error_code: 'quota_exceeded',
        provider: 'openai',
      }
      const terminalSuccess: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e2',
        request_id: 'req-fb-2',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'success',
        fallback_used: true,
        provider: 'deepseek',
      }

      // Direct unit check on mapping helper
      const mapped = mapFallbackToToast(terminalSuccess, [attemptEvent])
      expect(mapped.level).toBe('info')
      expect(mapped.message).toBe('Kuota provider utama habis. Jawaban tersedia melalui provider cadangan.')
      expect(mapped.primaryProvider).toBe('openai')

      handleDiagnosticsEvent(attemptEvent)
      expect(useNotificationStore.getState().toasts).toHaveLength(0)

      handleDiagnosticsEvent(terminalSuccess)
      const toasts = useNotificationStore.getState().toasts
      expect(toasts).toHaveLength(1)
      expect(toasts[0].level).toBe('info')
      expect(toasts[0].message).toBe('Kuota provider utama habis. Jawaban tersedia melalui provider cadangan.')
      expect(toasts[0].level).not.toBe('error')
    })

    it('deduplicates fallback info within the same incident scope', () => {
      const attempt1: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'req-fb-3a',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'attempt',
        outcome: 'failed',
        cause_category: 'timeout',
        provider: 'openai',
      }
      const terminal1: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e2',
        request_id: 'req-fb-3a',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'success',
        fallback_used: true,
        provider: 'deepseek',
      }
      handleDiagnosticsEvent(attempt1)
      handleDiagnosticsEvent(terminal1)
      expect(useNotificationStore.getState().toasts).toHaveLength(1)

      // Second identical fallback request within cooldown
      const attempt2: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e3',
        request_id: 'req-fb-3b',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'attempt',
        outcome: 'failed',
        cause_category: 'timeout',
        provider: 'openai',
      }
      const terminal2: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e4',
        request_id: 'req-fb-3b',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'success',
        fallback_used: true,
        provider: 'deepseek',
      }
      handleDiagnosticsEvent(attempt2)
      handleDiagnosticsEvent(terminal2)
      // Throttled: no duplicate fallback toast
      expect(useNotificationStore.getState().toasts).toHaveLength(1)
    })

    it('does NOT recover primary provider incidents when fallback succeeds', () => {
      const mgr = new IncidentManager()
      const primaryKey = createIncidentKey({
        window: 'main',
        source: 'ai',
        provider: 'openai',
        causeCategory: 'timeout',
        configRevision: 'default',
      })
      mgr.recordFailure({
        key: primaryKey,
        title: 'Batas Waktu AI',
        message: 'Permintaan AI melewati batas waktu',
      })
      expect(mgr.getIncident(primaryKey)?.status).toBe('active')

      // Fallback request succeeds using deepseek
      const attempt: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'req-4',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'attempt',
        outcome: 'failed',
        cause_category: 'timeout',
        provider: 'openai',
      }
      const terminal: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e2',
        request_id: 'req-4',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'success',
        fallback_used: true,
        provider: 'deepseek',
      }
      handleDiagnosticsEvent(attempt, mgr)
      handleDiagnosticsEvent(terminal, mgr)

      // Primary incident should still be active
      expect(mgr.getIncident(primaryKey)?.status).toBe('active')

      // Now primary itself succeeds on a future request
      const primarySuccess: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e3',
        request_id: 'req-5',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'success',
        fallback_used: false,
        provider: 'openai',
      }
      handleDiagnosticsEvent(primarySuccess, mgr)
      expect(mgr.getIncident(primaryKey)?.status).toBe('recovered')
    })
  })

  describe('Suppressed and Non-AI Operations', () => {
    it('does not trigger toast for settings connection tests', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'settings',
        phase: 'terminal',
        outcome: 'failed',
        cause_category: 'network',
      }
      handleDiagnosticsEvent(event)
      expect(useNotificationStore.getState().toasts).toHaveLength(0)
    })

    it('does not trigger toast for logger degradation diagnostics', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'logger',
        phase: 'terminal',
        outcome: 'failed',
      }
      handleDiagnosticsEvent(event)
      expect(useNotificationStore.getState().toasts).toHaveLength(0)
    })

    it('does not trigger toast for cancelled or superseded operations', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'cancelled',
      }
      handleDiagnosticsEvent(event)
      expect(useNotificationStore.getState().toasts).toHaveLength(0)
    })

    it('does not trigger toast for step execution failure without AI provider', () => {
      const event: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'step_execution',
        phase: 'terminal',
        outcome: 'failed',
      }
      handleDiagnosticsEvent(event)
      expect(useNotificationStore.getState().toasts).toHaveLength(0)
    })
  })

  describe('Network Offline and Online Lifecycle', () => {
    it('shows offline warning toast when offline occurs', () => {
      handleOffline('main')
      const toasts = useNotificationStore.getState().toasts
      expect(toasts).toHaveLength(1)
      expect(toasts[0].level).toBe('warning')
      expect(toasts[0].message).toBe('Perangkat terdeteksi offline')
    })

    it('deduplicates terminal network failures into the active offline incident', () => {
      handleOffline('main')
      expect(useNotificationStore.getState().toasts).toHaveLength(1)

      // Network terminal failure arrives while device is offline
      const netEvent: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        cause_category: 'network',
        provider: 'openai',
      }
      handleDiagnosticsEvent(netEvent)
      // Still only 1 toast, no separate provider unreachable toast
      expect(useNotificationStore.getState().toasts).toHaveLength(1)
      expect(useNotificationStore.getState().toasts[0].message).toBe('Perangkat terdeteksi offline')
    })

    it('still shows authentication failure as a distinct toast while offline', () => {
      handleOffline('main')
      expect(useNotificationStore.getState().toasts).toHaveLength(1)

      const authEvent: DiagnosticsUiEvent = {
        schema_version: 1,
        event_id: 'e1',
        request_id: 'r1',
        origin_window_id: 'main',
        operation: 'chat',
        phase: 'terminal',
        outcome: 'failed',
        cause_category: 'authentication',
        provider: 'openai',
      }
      handleDiagnosticsEvent(authEvent)
      // Distinct auth incident is shown alongside offline
      expect(useNotificationStore.getState().toasts).toHaveLength(2)
      expect(useNotificationStore.getState().toasts[0].message).toBe(
        'Autentikasi provider gagal. Periksa API key di Pengaturan.'
      )
    })

    it('ends offline incident and removes offline toast on online without showing internet pulih', () => {
      handleOffline('main')
      expect(useNotificationStore.getState().toasts).toHaveLength(1)

      handleOnline('main')
      // Offline toast removed, no new toast added
      const toasts = useNotificationStore.getState().toasts
      expect(toasts).toHaveLength(0)
      expect(toasts.some((t) => t.message.toLowerCase().includes('pulih'))).toBe(false)
    })
  })

  describe('IncidentManager Throttling and Cache Bounds', () => {
    it('throttles repeated failures within 60s cooldown and updates counter', () => {
      const mgr = new IncidentManager()
      const key = 'test:failure:1'
      const t0 = 1000

      // 1st failure
      const res1 = mgr.recordFailure({
        key,
        title: 'Error',
        message: 'Timeout',
        now: t0,
      })
      expect(res1.shouldToast).toBe(true)
      expect(mgr.getIncident(key)?.failureCount).toBe(1)
      expect(useNotificationStore.getState().toasts).toHaveLength(1)

      // 2nd failure at t0 + 10s (within cooldown)
      const res2 = mgr.recordFailure({
        key,
        title: 'Error',
        message: 'Timeout',
        now: t0 + 10_000,
      })
      expect(res2.shouldToast).toBe(false)
      expect(mgr.getIncident(key)?.failureCount).toBe(2)
      expect(useNotificationStore.getState().toasts).toHaveLength(1)

      // 3rd failure at t0 + 50s (within cooldown)
      const res3 = mgr.recordFailure({
        key,
        title: 'Error',
        message: 'Timeout',
        now: t0 + 50_000,
      })
      expect(res3.shouldToast).toBe(false)
      expect(mgr.getIncident(key)?.failureCount).toBe(3)
      expect(useNotificationStore.getState().toasts).toHaveLength(1)
    })

    it('shows reminder toast after 60s cooldown if previous toast is gone', () => {
      const mgr = new IncidentManager()
      const key = 'test:failure:reminder'
      const t0 = 1000

      const res1 = mgr.recordFailure({
        key,
        title: 'Error',
        message: 'Timeout',
        now: t0,
      })
      expect(res1.shouldToast).toBe(true)
      expect(useNotificationStore.getState().toasts).toHaveLength(1)

      // Dismiss / remove the first toast
      if (res1.toastId) {
        useNotificationStore.getState().removeToast(res1.toastId)
      }
      expect(useNotificationStore.getState().toasts).toHaveLength(0)

      // Failure after cooldown (t0 + 65s)
      const res2 = mgr.recordFailure({
        key,
        title: 'Error',
        message: 'Timeout',
        now: t0 + COOLDOWN_MS + 5_000,
      })
      expect(res2.shouldToast).toBe(true)
      expect(useNotificationStore.getState().toasts).toHaveLength(1)
      expect(mgr.getIncident(key)?.failureCount).toBe(2)
    })

    it('does not show duplicate reminder if old toast is still visible after cooldown', () => {
      const mgr = new IncidentManager()
      const key = 'test:failure:still-visible'
      const t0 = 1000

      mgr.recordFailure({
        key,
        title: 'Error',
        message: 'Timeout',
        now: t0,
      })
      expect(useNotificationStore.getState().toasts).toHaveLength(1)

      // Toast is kept in store (e.g. user is hovering/inspecting it)
      const res2 = mgr.recordFailure({
        key,
        title: 'Error',
        message: 'Timeout',
        now: t0 + COOLDOWN_MS + 5_000,
      })
      expect(res2.shouldToast).toBe(false)
      expect(useNotificationStore.getState().toasts).toHaveLength(1)
    })

    it('bounds incident cache to 128 entries with LRU eviction', () => {
      const mgr = new IncidentManager(MAX_INCIDENT_CACHE)

      for (let i = 0; i < 135; i++) {
        mgr.recordFailure({
          key: `incident-key-${i}`,
          title: `Error ${i}`,
          message: `Failure ${i}`,
          now: 1000 + i,
        })
      }

      expect(mgr.size).toBe(MAX_INCIDENT_CACHE)
      // The oldest 7 entries (0..6) should have been evicted
      expect(mgr.getIncident('incident-key-0')).toBeUndefined()
      expect(mgr.getIncident('incident-key-6')).toBeUndefined()
      expect(mgr.getIncident('incident-key-7')).toBeDefined()
      expect(mgr.getIncident('incident-key-134')).toBeDefined()
    })

    it('clears scope on configuration revision change without claiming recovery', () => {
      const mgr = new IncidentManager()
      const key1 = createIncidentKey({
        window: 'main',
        source: 'ai',
        provider: 'openai',
        causeCategory: 'timeout',
        configRevision: 'rev-1',
      })

      mgr.setConfigRevision('rev-1')
      mgr.recordFailure({
        key: key1,
        title: 'Error',
        message: 'Timeout',
      })
      expect(mgr.getIncident(key1)?.status).toBe('active')

      // Change config revision
      mgr.setConfigRevision('rev-2')
      expect(mgr.size).toBe(0)

      // In new revision, same failure causes fresh toast
      const key2 = createIncidentKey({
        window: 'main',
        source: 'ai',
        provider: 'openai',
        causeCategory: 'timeout',
        configRevision: 'rev-2',
      })
      const res = mgr.recordFailure({
        key: key2,
        title: 'Error',
        message: 'Timeout',
      })
      expect(res.shouldToast).toBe(true)
      expect(mgr.getIncident(key2)?.failureCount).toBe(1)
    })

    it('ignores out-of-order success from a request started before latest failure', () => {
      const mgr = new IncidentManager()
      const key = 'test:provider:out-of-order'

      // Failure occurs on request with seq = 10
      mgr.recordFailure({
        key,
        title: 'Error',
        message: 'Timeout',
        seq: 10,
        now: 1000,
      })
      expect(mgr.getIncident(key)?.status).toBe('active')

      // Late success arrives from an older request that started at seq = 5
      const recoveredOld = mgr.recordSuccess({
        key,
        seq: 5,
        now: 1500,
      })
      expect(recoveredOld).toBe(false)
      expect(mgr.getIncident(key)?.status).toBe('active')

      // Success arrives from a newer request started at seq = 12
      const recoveredNew = mgr.recordSuccess({
        key,
        seq: 12,
        now: 2000,
      })
      expect(recoveredNew).toBe(true)
      expect(mgr.getIncident(key)?.status).toBe('recovered')
    })
  })

  describe('Lifecycle and Listener Cleanup', () => {
    it('attaches and cleanly removes window event listeners on initNotificationTriggers', () => {
      const addSpy = vi.spyOn(window, 'addEventListener')
      const removeSpy = vi.spyOn(window, 'removeEventListener')

      const cleanup = initNotificationTriggers()
      expect(addSpy).toHaveBeenCalledWith('offline', expect.any(Function))
      expect(addSpy).toHaveBeenCalledWith('online', expect.any(Function))

      cleanup()
      expect(removeSpy).toHaveBeenCalledWith('offline', expect.any(Function))
      expect(removeSpy).toHaveBeenCalledWith('online', expect.any(Function))
    })
  })
})
