/**
 * Custom Hook: useAIStatus
 * Manages AI connection status and reconnection logic
 */

import { useState, useEffect, useCallback } from 'react'
import { tauriInvoke } from '../utils/tauri'
import type { AIStatus } from '../../types'

export function useAIStatus() {
  const [status, setStatus] = useState<AIStatus>('checking')

  useEffect(() => {
    initConnectionStatus()
  }, [])

  async function initConnectionStatus() {
    try {
      const hasKey = await tauriInvoke<boolean>('cmd_has_9router_key')
      setStatus(hasKey ? 'connected' : 'disconnected')
      window.dispatchEvent(new Event('ai-settings-updated'))
    } catch {
      setStatus('disconnected')
    }
  }

  const reconnect = useCallback(async () => {
    if (status === 'reconnecting') return
    setStatus('reconnecting')
    try {
      const ok = await tauriInvoke<boolean>('cmd_check_ai_status')
      setStatus(ok ? 'connected' : 'disconnected')
    } catch {
      setStatus('disconnected')
    }
  }, [status])

  return { status, reconnect, refresh: initConnectionStatus }
}
