import { tauriInvoke } from '../../shared/utils/tauri'
import type { StateCreator } from 'zustand'
import type { ChatMessage, DatasetProfile, ObjectiveSpec, PlannedStep, Session, Step, StepStatus, StepType } from '../../types'
import type { DatasetAccessMode } from '../../features/dataset-access/datasetAccess.types'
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
  dataset_access_mode: DatasetAccessMode | null
  objective?: ObjectiveSpec | null
  planned_steps: PlannedStep[]
  chat_history?: RestoredChatMessage[]
}

export const createSessionSlice: StateCreator<
  PipelineStore,
  [],
  [],
  SessionSlice
> = (set, get) => ({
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

  loadSession: async (sessionId: string, fromProjectImport = false) => {
    if (get().isApplyingAlgorithmChange || (get().isLoading && !fromProjectImport) || get().isPlanningPreview) return false
    let generation = get().projectGeneration
    set({ isLoading: true, error: null })
    try {
      const restored = await tauriInvoke<SessionRestorePayload>('cmd_load_session', { sessionId })
      if (get().projectGeneration !== generation) return false
      const objective = restored.objective ?? null
      // Older projects may persist an empty target column, which must fall back
      // to the dataset's first candidate instead of restoring as "".
      const initialTarget =
        objective?.target_column || restored.dataset_profile?.target_candidates?.[0] || null
      const hasRestoredPipeline = restored.planned_steps.length > 0
      const interviewDone = Boolean(objective) || hasRestoredPipeline
      const withStatus: PlannedStep[] = restored.planned_steps.map((s) => ({
        ...s,
        status: (s.status || 'pending') as StepStatus,
      }))

      const steps: Step[] = restored.planned_steps.map((s) => ({
        id: s.id,
        step_type: s.step_type as StepType,
        step_name: s.step_name,
        step_order: s.step_order,
        status: (s.status || 'pending') as StepStatus,
      }))

      const restoredChat: ChatMessage[] = (restored.chat_history || []).map((c) => ({
        id: `chat-${c.id}`,
        role: c.role === 'assistant' ? 'assistant' : 'user',
        content: c.content,
        timestamp: c.created_at ? new Date(c.created_at) : new Date(),
        related_step_id: c.related_step_id ?? null,
      }))

      get().resetWorkspaceState()
      get().beginNewProject()
      generation = get().projectGeneration
      set({
        csvPath: restored.dataset_path,
        datasetProfile: restored.dataset_profile,
        datasetAccessMode: restored.dataset_access_mode,
        isDatasetAccessModalOpen: Boolean(restored.dataset_profile) && !restored.dataset_access_mode,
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
        trainingMode: objective?.training_mode ?? 'single',
        multiModelCandidates: objective?.multi_model_candidates ?? [],
        objective: objective?.objective_text ?? '',
        objectiveSpec: objective,
        isInterviewDone: interviewDone,
        interviewPhase: interviewDone ? 'done' : 'interview',
        plannedSteps: withStatus,
        steps,
        chatHistory: restoredChat,
        currentView: 'pipeline',
        loadingMessage: fromProjectImport ? get().loadingMessage : null,
        regeneratingStepIds: [],
      })
      get().recordPersistedMutation()
      return true
    } catch (e) {
      if (get().projectGeneration === generation) set({ error: String(e) })
      return false
    } finally {
      if (get().projectGeneration === generation && !get().loadingMessage) set({ isLoading: false })
    }
  },

  resetPipeline: async () => {
    if (get().isApplyingAlgorithmChange || get().isLoading || get().isPlanningPreview) return
    const generation = get().projectGeneration
    set({ isLoading: true, error: null })
    try {
      await tauriInvoke('cmd_end_python_session')
      if (get().projectGeneration !== generation) return
      get().resetWorkspaceState()
      get().beginNewProject()
      set({ isLoading: false, loadingMessage: null, regeneratingStepIds: [] })
    } catch (error) {
      if (get().projectGeneration === generation) set({ error: String(error), isLoading: false })
    }
  },
})
