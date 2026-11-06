import { useEffect } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { subscribeDiagnostics } from '../../diagnostics'
import type { DiagnosticsUiEvent, CauseCategory } from '../../../shared/types/diagnostics'
import { useNotificationStore } from '../stores/notificationStore'
import type { NotificationLevel } from '../types'

export const COOLDOWN_MS = 60_000 // 60 seconds
export const MAX_INCIDENT_CACHE = 128
export const MAX_ATTEMPT_CACHE = 128
export const DEFAULT_CONFIG_REVISION = 'default'

export interface IncidentKeyParams {
  window?: string
  source: 'ai' | 'network' | 'fallback'
  provider?: string
  causeCategory?: string
  configRevision?: string
}

export function createIncidentKey(params: IncidentKeyParams): string {
  const win = params.window || 'main'
  const source = params.source
  const provider = params.provider || 'none'
  const cause = params.causeCategory || 'unknown'
  const rev = params.configRevision || DEFAULT_CONFIG_REVISION
  return `${win}:${source}:${provider}:${cause}:${rev}`
}

export interface IncidentRecord {
  key: string
  status: 'active' | 'recovered'
  failureCount: number
  firstFailedAt: number
  lastFailedAt: number
  lastNotifiedAt: number
  lastResolvedAt?: number
  lastFailedSeq: number
  toastId?: string
  configRevision: string
}

export class IncidentManager {
  private cache = new Map<string, IncidentRecord>()
  private configRevision: string = DEFAULT_CONFIG_REVISION
  private requestSeq = 0

  constructor(
    private maxEntries = MAX_INCIDENT_CACHE,
    private cooldownMs = COOLDOWN_MS
  ) {}

  public getNextSeq(): number {
    this.requestSeq += 1
    return this.requestSeq
  }

  public getConfigRevision(): string {
    return this.configRevision
  }

  public setConfigRevision(newRevision: string | number): void {
    const rev = String(newRevision)
    if (this.configRevision !== rev) {
      this.configRevision = rev
      // Prune old scope without marking as recovered
      this.cache.clear()
    }
  }

  public getIncident(key: string): IncidentRecord | undefined {
    return this.cache.get(key)
  }

  public isOfflineActive(windowId = 'main'): boolean {
    const offlineKey = createIncidentKey({
      window: windowId,
      source: 'network',
      provider: 'none',
      causeCategory: 'offline',
      configRevision: this.configRevision,
    })
    const inc = this.cache.get(offlineKey)
    return inc?.status === 'active'
  }

  public recordFailure(params: {
    key: string
    title: string
    message: string
    level?: NotificationLevel
    seq?: number
    now?: number
  }): { shouldToast: boolean; toastId?: string } {
    const now = params.now ?? Date.now()
    const seq = params.seq ?? this.getNextSeq()
    let entry = this.cache.get(params.key)

    if (!entry) {
      const toastId = useNotificationStore.getState().addToast({
        title: params.title,
        message: params.message,
        level: params.level ?? 'error',
        incidentKey: params.key,
      })

      entry = {
        key: params.key,
        status: 'active',
        failureCount: 1,
        firstFailedAt: now,
        lastFailedAt: now,
        lastNotifiedAt: now,
        lastFailedSeq: seq,
        toastId,
        configRevision: this.configRevision,
      }
      this.setBounded(params.key, entry)
      return { shouldToast: true, toastId }
    }

    if (entry.status === 'recovered') {
      const toastId = useNotificationStore.getState().addToast({
        title: params.title,
        message: params.message,
        level: params.level ?? 'error',
        incidentKey: params.key,
      })

      entry.status = 'active'
      entry.failureCount = 1
      entry.firstFailedAt = now
      entry.lastFailedAt = now
      entry.lastNotifiedAt = now
      entry.lastFailedSeq = seq
      entry.toastId = toastId
      this.touch(params.key, entry)
      return { shouldToast: true, toastId }
    }

    // Repeated failure while active
    entry.failureCount += 1
    entry.lastFailedAt = now
    entry.lastFailedSeq = Math.max(entry.lastFailedSeq, seq)
    this.touch(params.key, entry)

    // Check cooldown
    const cooldownElapsed = now - entry.lastNotifiedAt >= this.cooldownMs
    if (cooldownElapsed) {
      // Check if old toast is still visible in store
      const storeToasts = useNotificationStore.getState().toasts
      const isOldToastVisible = storeToasts.some(
        (t) => t.id === entry?.toastId || t.incidentKey === params.key
      )

      if (!isOldToastVisible) {
        const toastId = useNotificationStore.getState().addToast({
          title: params.title,
          message: params.message,
          level: params.level ?? 'error',
          incidentKey: params.key,
        })
        entry.lastNotifiedAt = now
        entry.toastId = toastId
        return { shouldToast: true, toastId }
      }
    }

    return { shouldToast: false }
  }

  public recordSuccess(params: {
    key: string
    seq?: number
    now?: number
    removeToastOnRecover?: boolean
  }): boolean {
    const entry = this.cache.get(params.key)
    if (!entry || entry.status !== 'active') return false

    // Out-of-order check
    if (params.seq !== undefined && params.seq < entry.lastFailedSeq) {
      return false
    }

    entry.status = 'recovered'
    entry.lastResolvedAt = params.now ?? Date.now()
    this.touch(params.key, entry)

    if (params.removeToastOnRecover !== false && entry.toastId) {
      useNotificationStore.getState().removeToast(entry.toastId)
    }

    return true
  }

  public recoverProviderIncidents(params: {
    windowId?: string
    provider: string
    seq?: number
    now?: number
  }): void {
    const win = params.windowId || 'main'
    for (const [key, entry] of this.cache.entries()) {
      if (entry.status !== 'active') continue

      if (params.seq !== undefined && params.seq < entry.lastFailedSeq) continue

      const prefix = `${win}:ai:${params.provider}:`
      const fallbackPrefix = `${win}:fallback:${params.provider}->`

      if (key.startsWith(prefix) || key.startsWith(fallbackPrefix)) {
        entry.status = 'recovered'
        entry.lastResolvedAt = params.now ?? Date.now()
        this.touch(key, entry)
      }
    }
  }

  private setBounded(key: string, value: IncidentRecord): void {
    boundedMapSet(this.cache, key, value, this.maxEntries)
  }

  private touch(key: string, value: IncidentRecord): void {
    this.cache.delete(key)
    this.cache.set(key, value)
  }

  public clear(): void {
    this.cache.clear()
    this.requestSeq = 0
  }

  public get size(): number {
    return this.cache.size
  }
}

// Global singleton instance
export const incidentManager = new IncidentManager()

function boundedMapSet<K, V>(map: Map<K, V>, key: K, value: V, max = 128): void {
  map.delete(key)
  map.set(key, value)
  if (map.size > max) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
}

const requestAttempts = new Map<string, DiagnosticsUiEvent[]>()
const requestSeqMap = new Map<string, number>()

function getRequestSeq(requestId: string): number {
  let seq = requestSeqMap.get(requestId)
  if (seq === undefined) {
    seq = incidentManager.getNextSeq()
    boundedMapSet(requestSeqMap, requestId, seq, MAX_ATTEMPT_CACHE)
  }
  return seq
}

export function getSafeWindowLabel(): string {
  try {
    return getCurrentWindow().label
  } catch {
    return 'main'
  }
}

export function mapAiFailureToToast(
  event: DiagnosticsUiEvent,
  attempts: DiagnosticsUiEvent[] = []
): { title: string; message: string; level: NotificationLevel; causeCategory: string } {
  // Check if multiple attempts failed with mixed causes
  const attemptCauses = attempts.map((a) => a.cause_category).filter(Boolean) as CauseCategory[]
  const uniqueCauses = new Set(attemptCauses)

  if (uniqueCauses.size > 1) {
    return {
      title: 'Layanan AI',
      message: 'AI belum dapat memproses permintaan. Coba lagi atau periksa pengaturan provider.',
      level: 'error',
      causeCategory: 'mixed',
    }
  }

  const cause = event.cause_category || (attemptCauses.length === 1 ? attemptCauses[0] : undefined)
  const code = event.error_code

  if (cause === 'timeout' || code === 'timeout') {
    return {
      title: 'Batas Waktu AI',
      message: 'Permintaan AI melewati batas waktu',
      level: 'error',
      causeCategory: 'timeout',
    }
  }

  if (code === 'rate_limited') {
    return {
      title: 'Batas Permintaan AI',
      message: 'Terlalu banyak permintaan, coba lagi nanti',
      level: 'error',
      causeCategory: 'rate_limited',
    }
  }

  if (cause === 'quota' || code === 'quota_exceeded') {
    return {
      title: 'Kuota AI Habis',
      message: 'Kuota penggunaan provider telah habis',
      level: 'error',
      causeCategory: 'quota',
    }
  }

  if (cause === 'authentication' || code === 'authentication') {
    return {
      title: 'Autentikasi AI Gagal',
      message: 'Autentikasi provider gagal. Periksa API key di Pengaturan.',
      level: 'error',
      causeCategory: 'authentication',
    }
  }

  if (code === 'forbidden') {
    return {
      title: 'Akses AI Ditolak',
      message: 'Akses provider ditolak. Periksa izin akun Anda.',
      level: 'error',
      causeCategory: 'forbidden',
    }
  }

  if (cause === 'network' || code === 'provider_http_error' || code === 'provider_server_error') {
    return {
      title: 'Koneksi Provider',
      message: 'Koneksi ke provider gagal',
      level: 'error',
      causeCategory: 'network',
    }
  }

  if (code === ('not_configured' as unknown)) {
    return {
      title: 'Pengaturan Provider',
      message: 'Belum ada provider yang dikonfigurasi. Atur provider di Pengaturan.',
      level: 'warning',
      causeCategory: 'not_configured',
    }
  }

  return {
    title: 'Layanan AI',
    message: 'AI belum dapat memproses permintaan. Coba lagi atau periksa pengaturan provider.',
    level: 'error',
    causeCategory: 'unknown',
  }
}

export function mapFallbackToToast(
  _event?: DiagnosticsUiEvent,
  attempts: DiagnosticsUiEvent[] = []
): { title: string; message: string; level: NotificationLevel; causeCategory: string; primaryProvider: string } {
  const hadQuotaFailure = attempts.some(
    (a) => a.cause_category === 'quota' || a.error_code === 'quota_exceeded'
  )
  const primaryProvider = attempts[0]?.provider || 'primary'

  if (hadQuotaFailure) {
    return {
      title: 'Provider Cadangan',
      message: 'Kuota provider utama habis. Jawaban tersedia melalui provider cadangan.',
      level: 'info',
      causeCategory: 'quota',
      primaryProvider,
    }
  }

  return {
    title: 'Provider Cadangan',
    message: 'Jawaban tersedia melalui provider cadangan',
    level: 'info',
    causeCategory: 'fallback',
    primaryProvider,
  }
}

const AI_OPERATIONS = new Set(['chat', 'objective', 'planning', 'recommendation'])

export function handleDiagnosticsEvent(
  event: DiagnosticsUiEvent,
  mgr: IncidentManager = incidentManager
): void {
  // Suppress settings connection tests and logger diagnostics
  if (event.operation === 'settings' || event.operation === 'logger') {
    return
  }

  // Cancelled or superseded operations do not trigger provider failure toasts
  if (event.outcome === 'cancelled' || event.outcome === 'blocked') {
    return
  }

  const seq = getRequestSeq(event.request_id)

  if (event.phase === 'attempt') {
    if (event.outcome === 'failed') {
      const existing = requestAttempts.get(event.request_id) || []
      existing.push(event)
      boundedMapSet(requestAttempts, event.request_id, existing, MAX_ATTEMPT_CACHE)
    }
    // Attempt failures never trigger request failure toast directly
    return
  }

  // Terminal phase
  const attempts = requestAttempts.get(event.request_id) || []
  const windowId = event.origin_window_id || getSafeWindowLabel()

  if (event.outcome === 'success') {
    if (event.fallback_used) {
      // Fallback succeeded
      const fallbackMapping = mapFallbackToToast(event, attempts)
      const fallbackProvider = event.provider || 'fallback'
      const key = createIncidentKey({
        window: windowId,
        source: 'fallback',
        provider: `${fallbackMapping.primaryProvider}->${fallbackProvider}`,
        causeCategory: fallbackMapping.causeCategory,
        configRevision: mgr.getConfigRevision(),
      })

      mgr.recordFailure({
        key,
        title: fallbackMapping.title,
        message: fallbackMapping.message,
        level: fallbackMapping.level,
        seq,
      })
    } else if (event.provider) {
      // Primary succeeded on this request: recover active incidents for this provider
      mgr.recoverProviderIncidents({
        windowId,
        provider: event.provider,
        seq,
      })
    }

    requestAttempts.delete(event.request_id)
    return
  }

  if (event.outcome === 'failed') {
    // Only handle AI operations or events with explicit AI provider
    const isAi = AI_OPERATIONS.has(event.operation) || Boolean(event.provider)
    if (!isAi) {
      requestAttempts.delete(event.request_id)
      return
    }

    // If browser is already offline and this failure is network-related,
    // deduplicate into the offline incident (no duplicate toast)
    const isDeviceOffline =
      mgr.isOfflineActive(windowId) ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)

    if (isDeviceOffline && (event.cause_category === 'network' || event.error_code === 'provider_http_error')) {
      const offlineKey = createIncidentKey({
        window: windowId,
        source: 'network',
        provider: 'none',
        causeCategory: 'offline',
        configRevision: mgr.getConfigRevision(),
      })
      mgr.recordFailure({
        key: offlineKey,
        title: 'Jaringan Terputus',
        message: 'Perangkat terdeteksi offline',
        level: 'warning',
        seq,
      })
      requestAttempts.delete(event.request_id)
      return
    }

    // Map error to safe toast copy
    const toastConfig = mapAiFailureToToast(event, attempts)
    const providerStr = event.provider || (attempts.length === 1 ? attempts[0].provider : undefined) || 'all'
    const key = createIncidentKey({
      window: windowId,
      source: 'ai',
      provider: providerStr,
      causeCategory: toastConfig.causeCategory,
      configRevision: mgr.getConfigRevision(),
    })

    mgr.recordFailure({
      key,
      title: toastConfig.title,
      message: toastConfig.message,
      level: toastConfig.level,
      seq,
    })

    requestAttempts.delete(event.request_id)
  }
}

export function handleOffline(windowId = getSafeWindowLabel(), mgr: IncidentManager = incidentManager): void {
  const offlineKey = createIncidentKey({
    window: windowId,
    source: 'network',
    provider: 'none',
    causeCategory: 'offline',
    configRevision: mgr.getConfigRevision(),
  })
  mgr.recordFailure({
    key: offlineKey,
    title: 'Jaringan Terputus',
    message: 'Perangkat terdeteksi offline',
    level: 'warning',
  })
}

export function handleOnline(windowId = getSafeWindowLabel(), mgr: IncidentManager = incidentManager): void {
  const offlineKey = createIncidentKey({
    window: windowId,
    source: 'network',
    provider: 'none',
    causeCategory: 'offline',
    configRevision: mgr.getConfigRevision(),
  })
  // Ending the offline incident removes the offline toast if present, without toast "internet pulih"
  mgr.recordSuccess({
    key: offlineKey,
    removeToastOnRecover: true,
  })
}

export function initNotificationTriggers(options?: {
  incidentManager?: IncidentManager
  windowLabel?: string
}): () => void {
  const mgr = options?.incidentManager ?? incidentManager
  const winLabel = options?.windowLabel ?? getSafeWindowLabel()

  const unsubscribeDiagnostics = subscribeDiagnostics((event) => {
    handleDiagnosticsEvent(event, mgr)
  })

  const onOffline = () => handleOffline(winLabel, mgr)
  const onOnline = () => handleOnline(winLabel, mgr)

  if (typeof window !== 'undefined') {
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)

    // Initial offline check
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      handleOffline(winLabel, mgr)
    }
  }

  return () => {
    unsubscribeDiagnostics()
    if (typeof window !== 'undefined') {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
    }
  }
}

export function useNotificationTriggers(): void {
  useEffect(() => {
    return initNotificationTriggers()
  }, [])
}

export function resetNotificationTriggersForTests(): void {
  incidentManager.clear()
  requestAttempts.clear()
  requestSeqMap.clear()
}
