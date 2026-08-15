/**
 * Text Labels - All user-facing strings
 */

export const STATUS_LABELS = {
  success: '✅ Berhasil',
  failed: '❌ Gagal',
  running: '⏳ Berjalan...',
  pending: '⏳ Menunggu',
  skipped: '⏭ Skips',
} as const

export const AI_STATUS_LABELS = {
  connected: '9Router Online',
  disconnected: 'Offline — Klik Reconnect',
  reconnecting: 'Menghubungkan...',
  checking: 'Checking...',
} as const

export const LOCK_LABEL = '🔒 Menunggu step sebelumnya' as const
