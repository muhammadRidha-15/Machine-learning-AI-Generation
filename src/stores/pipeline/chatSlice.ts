import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { ChatMessage, ChatResult, StepContext, StepStatus } from '../../types'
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

  sendChat: async (message, automaticStepId, targetStepId) => {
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
        targetStepId,
      })
      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.message,
        timestamp: new Date(),
        related_step_id: result.related_step_id ?? null,
      }
      set((state) => ({ chatHistory: [...state.chatHistory, assistantMsg] }))
    } catch (e) {
      set({ error: typeof e === 'string' ? e : e instanceof Error ? e.message : String(e) })
    } finally {
      set({ isSendingChat: false })
    }
  },

  applyChatCodeToStep: async (stepId, script) => {
    const { projectGeneration, currentSession } = get()
    const sessionId = currentSession?.id ?? null
    try {
      await tauriInvoke('cmd_apply_chat_code_to_step', { stepId, script })
      if (get().projectGeneration !== projectGeneration || (get().currentSession?.id ?? null) !== sessionId) {
        return { success: false, error: 'Sesi atau proyek berubah sebelum kode diterapkan.' }
      }
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId
            ? {
                ...s,
                generated_script: script,
                status: 'pending' as StepStatus,
                execution_result: undefined,
                user_decision: undefined,
              }
            : s,
        ),
      }))
      get().recordPersistedMutation()
      return { success: true }
    } catch (e) {
      const error = typeof e === 'string' ? e : e instanceof Error ? e.message : String(e)
      return { success: false, error }
    }
  },
})
