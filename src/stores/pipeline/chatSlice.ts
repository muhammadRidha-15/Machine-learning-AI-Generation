import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { ChatMessage, ChatResult, StepContext } from '../../types'
import type { ChatSlice, PipelineStore } from './types'

export const createChatSlice: StateCreator<
  PipelineStore,
  [],
  [],
  ChatSlice
> = (set, get) => ({
  chatHistory: [],
  isSendingChat: false,
  setChatHistory: (chatHistory) => set({ chatHistory }),

  sendChat: async (message, automaticStepId) => {
    const { plannedSteps, targetColumns, goalMode, chatHistory } = get()
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: message,
      timestamp: new Date(),
    }
    set((state) => ({
      chatHistory: [...state.chatHistory, userMsg],
      isSendingChat: true,
    }))
    try {
      const stepsContext: StepContext[] = plannedSteps.map((s) => ({
        step_id: s.id,
        step_type: s.step_type,
        step_name: s.step_name,
        status: s.status,
        technique: s.recommended_technique ?? null,
        user_decision: s.user_decision ?? null,
        generated_script: automaticStepId ? null : s.generated_script ?? null,
      }))

      // Ambil hingga 10 riwayat pesan percakapan terakhir (in-session context)
      const recentHistory = chatHistory.slice(-10).map((msg) => ({
        role: msg.role,
        content: msg.content,
      }))

      const result = await tauriInvoke<ChatResult>('cmd_send_chat', {
        message,
        stepsContext,
        targetColumns,
        goalMode: goalMode ?? 'specific',
        recentHistory,
        automaticStepId,
      })
      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.message,
        timestamp: new Date(),
      }
      set((state) => ({ chatHistory: [...state.chatHistory, assistantMsg] }))
    } catch (e) {
      set({ error: typeof e === 'string' ? e : e instanceof Error ? e.message : String(e) })
    } finally {
      set({ isSendingChat: false })
    }
  },
})
