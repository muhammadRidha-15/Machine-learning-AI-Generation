/**
 * Custom Hook: useTokenUsage
 * Tracks cumulative token usage and estimated cost from Rust backend
 */

import { useState, useEffect, useCallback } from 'react'
import { tauriInvoke } from '../utils/tauri'
import { listen } from '@tauri-apps/api/event'
import type { TokenUsage } from '../../types'

const initialUsage: TokenUsage = {
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
  estimated_cost_usd: 0,
}

export function useTokenUsage() {
  const [tokenUsage, setTokenUsage] = useState<TokenUsage>(initialUsage)

  const fetchUsage = useCallback(async () => {
    try {
      const data = await tauriInvoke<TokenUsage>('cmd_get_token_usage')
      setTokenUsage(data)
    } catch (e) {
      console.error('Failed to fetch token usage:', e)
    }
  }, [])

  const resetUsage = useCallback(async () => {
    try {
      const data = await tauriInvoke<TokenUsage>('cmd_reset_token_usage')
      setTokenUsage(data)
    } catch (e) {
      console.error('Failed to reset token usage:', e)
    }
  }, [])

  useEffect(() => {
    fetchUsage()

    const unlistenPromise = listen<TokenUsage>('token-usage-updated', (event) => {
      setTokenUsage(event.payload)
    })

    return () => {
      unlistenPromise.then((unlisten) => unlisten())
    }
  }, [fetchUsage])

  return { tokenUsage, resetUsage, refreshUsage: fetchUsage }
}
