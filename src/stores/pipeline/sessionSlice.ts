import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { ChatMessage, DatasetProfile, PlannedStep, Session, Step, StepStatus, StepType } from '../../types'
import type { PipelineStore, SessionSlice } from './types'

interface RestoredChatMessage {
  id: number
  session_id: string | null
  created_at: string
  role: string
  content: string
  related_step_id: string | null
  provider_used: string | null
}

interface SessionRestorePayload {
  session_id: string
  dataset_name: string
  dataset_path: string | null
  algorithm: string | null
  dataset_profile: DatasetProfile | null
  planned_steps: PlannedStep[]
  chat_history?: RestoredChatMessage[]
}

export const createSessionSlice: StateCreator<
  PipelineStore,
  [],
  [],
  SessionSlice
> = (set) => ({
  currentSession: null,
  sessionsList: [],

  fetchSessionsList: async () => {
    try {
      const list = await tauriInvoke<{ id: string; dataset_name: string }[]>('cmd_list_sessions')
      const formatted: Session[] = list.map((s) => ({
        id: s.id,
        dataset_name: s.dataset_name,
        problem_type: null,
        algorithm: null,
        algorithm_mode: null,
        status: 'active',
        final_accuracy: null,
      }))
      set({ sessionsList: formatted })
    } catch {
      // ignore
    }
  },

  loadSession: async (sessionId: string) => {
    set({ isLoading: true, error: null })
    try {
      const restored = await tauriInvoke<SessionRestorePayload>('cmd_load_session', { sessionId })
      const initialTarget = restored.dataset_profile?.target_candidates?.[0] ?? null
      const withStatus: PlannedStep[] = restored.planned_steps.map((s) => ({
        ...s,
        status: (s.generated_script ? 'success' : 'pending') as StepStatus,
      }))

      const steps: Step[] = restored.planned_steps.map((s) => ({
        id: s.id,
        step_type: s.step_type as StepType,
        step_name: s.step_name,
        step_order: s.step_order,
        status: (s.generated_script ? 'success' : 'pending') as StepStatus,
      }))

      const restoredChat: ChatMessage[] = (restored.chat_history || []).map((c) => ({
        id: `chat-${c.id}`,
        role: c.role === 'assistant' ? 'assistant' : 'user',
        content: c.content,
        timestamp: c.created_at ? new Date(c.created_at) : new Date(),
      }))

      set({
        csvPath: restored.dataset_path,
        datasetProfile: restored.dataset_profile,
        targetColumn: initialTarget,
        targetColumns: initialTarget ? [initialTarget] : [],
        currentSession: {
          id: restored.session_id,
          dataset_name: restored.dataset_name,
          problem_type: restored.dataset_profile?.problem_type ?? null,
          algorithm: restored.algorithm,
          algorithm_mode: 'auto',
          status: 'active',
          final_accuracy: null,
        },
        algorithm: restored.algorithm,
        plannedSteps: withStatus,
        steps,
        chatHistory: restoredChat,
        currentView: 'pipeline',
      })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  resetPipeline: async () => {
    try {
      await tauriInvoke('cmd_end_python_session')
    } catch {
    }
    set({
      csvPath: null,
      datasetProfile: null,
      targetColumn: null,
      targetColumns: [],
      objective: '',
      goalMode: null,
      objectiveExplanation: null,
      isInterpretingObjective: false,
      currentSession: null,
      algorithm: null,
      planMode: 'not_selected',
      algorithmRecommendation: null,
      algorithmValidationResult: null,
      isRecommendingAlgorithm: false,
      userOverrodeWarning: false,
      isAlgorithmLocked: false,
      steps: [],
      plannedSteps: [],
      activeStepId: null,
      chatHistory: [],
      pendingProposal: null,
      customStepReview: null,
      error: null,
    })
  },
})
