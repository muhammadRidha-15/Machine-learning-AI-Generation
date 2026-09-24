import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { ChatMessage, ChatResult, RegenerateResult, StepContext, StepStatus } from '../../types'
import type { ChatSlice, PipelineStore } from './types'

export const createChatSlice: StateCreator<
  PipelineStore,
  [],
  [],
  ChatSlice
> = (set, get) => ({
  chatHistory: [],
  pendingProposal: null,
  regeneratingStepId: null,
  isSendingChat: false,

  sendChat: async (message) => {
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
        generated_script: s.generated_script ?? null,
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
      })
      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.message,
        timestamp: new Date(),
      }
      set((state) => ({ chatHistory: [...state.chatHistory, assistantMsg] }))

      if (result.intent !== 'chat' && result.proposed_action) {
        set({
          pendingProposal: {
            proposed_action: result.proposed_action,
            step_id: result.step_id,
            step_type: result.step_type,
            technique: result.technique,
            step_name: result.step_name,
            target_position: result.target_position,
            generated_script: result.generated_script,
            instruction: result.instruction,
            intent: result.intent as 'regenerate_step' | 'modify_step' | 'objective_change' | 'add_step' | 'delete_step',
          }
        })
      }
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isSendingChat: false })
    }
  },

  setPendingProposal: (proposal) => set({ pendingProposal: proposal }),

  applyProposalScript: async (stepId: string, script: string) => {
    set({ regeneratingStepId: stepId })
    try {
      await get().saveStepScript(stepId, script)
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId
            ? {
                ...s,
                status: 'pending' as StepStatus,
                generated_script: script,
                execution_result: undefined,
                user_decision: undefined,
              }
            : s
        ),
        pendingProposal: null,
      }))
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ regeneratingStepId: null })
    }
  },

  regenerateStep: async (stepId, stepType, technique, instruction, parameters) => {
    set({ regeneratingStepId: stepId })
    try {
      const result = await tauriInvoke<RegenerateResult>('cmd_apply_chat_action', {
        stepId, stepType, technique, instruction, parameters,
      })
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId
            ? {
                ...s,
                status: 'pending' as StepStatus,
                generated_script: result.script,
                execution_result: undefined,
                user_decision: undefined,
                parameters: result.parameters ?? s.parameters,
              }
            : s
        ),
        pendingProposal: null,
      }))
      return result
    } catch (e) {
      set({ error: String(e) })
      return null
    } finally {
      set({ regeneratingStepId: null })
    }
  },
})
