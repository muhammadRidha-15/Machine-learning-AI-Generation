/**
 * Custom Hook: useAIStatus
 * Manages AI connection status and reconnection logic
 */

import { useState, useEffect, useCallback } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { AIStatus } from '../../types'

export function useAIStatus() {
  const [status, setStatus] = useState<AIStatus>('checking')

  useEffect(() => {
    initConnectionStatus()
  }, [])

  async function initConnectionStatus() {
    try {
      const hasKey = await invoke<boolean>('cmd_has_9router_key')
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
      const ok = await invoke<boolean>('cmd_check_ai_status')
      setStatus(ok ? 'connected' : 'disconnected')
    } catch {
      setStatus('disconnected')
    }
  }, [status])

  return { status, reconnect, refresh: initConnectionStatus }
}
