import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'
import type {
  DatasetProfile,
  Step,
  PlannedStep,
  StepStatus,
  UserDecision,
  StepResult,
  Session,
  ChatMessage,
  AIProvider,
  MemoryStats,
  AppView,
  GoalMode,
  ObjectiveResult,
  StepContext,
  ChatResult,
  ChatProposal,
  RegenerateResult,
} from '../types'

interface PipelineStore {
  // ─── Navigation ───────────────────────────────────────────────────────
  currentView: AppView
  setView: (view: AppView) => void

  // ─── Dataset ──────────────────────────────────────────────────────────
  csvPath: string | null
  datasetProfile: DatasetProfile | null
  targetColumn: string | null        // kept for single-select UI compat
  targetColumns: string[]
  objective: string
  goalMode: GoalMode | null
  objectiveExplanation: string | null
  isInterpretingObjective: boolean
  setTargetColumn: (col: string) => void
  setObjective: (val: string) => void

  // ─── Session ──────────────────────────────────────────────────────────
  currentSession: Session | null
  algorithm: string | null
  algorithmMode: 'auto' | 'manual' | null

  // ─── Pipeline Steps ───────────────────────────────────────────────────
  steps: Step[]
  plannedSteps: PlannedStep[]
  activeStepId: string | null

  // ─── Chat ─────────────────────────────────────────────────────────────
  chatHistory: ChatMessage[]
  pendingProposal: ChatProposal | null

  // ─── AI Provider ──────────────────────────────────────────────────────
  provider: AIProvider
  setProvider: (provider: AIProvider) => void

  // ─── Memory ───────────────────────────────────────────────────────────
  memoryStats: MemoryStats | null

  // ─── Loading / Error ──────────────────────────────────────────────────
  isLoading: boolean
  error: string | null
  clearError: () => void

  // ─── Actions ──────────────────────────────────────────────────────────
  uploadCSV: (path: string) => Promise<void>
  planPipeline: (targetColumns: string[], objective: string) => Promise<void>
  interpretObjective: (objective: string) => Promise<void>
  setPlannedSteps: (steps: PlannedStep[]) => void
  updateStepResult: (stepId: string, result: StepResult) => void
  updateStepDecision: (stepId: string, decision: UserDecision) => void
  runStep: (stepId: string, stepType: string) => Promise<StepResult | null>
  approveStep: (stepId: string) => Promise<void>
  skipStep: (stepId: string) => Promise<void>
  sendChat: (message: string) => Promise<void>
  setPendingProposal: (proposal: ChatProposal | null) => void
  regenerateStep: (stepId: string, stepType: string, technique: string) => Promise<RegenerateResult | null>
  rerunStepAndCascade: (stepId: string) => Promise<void>
  resetPipeline: () => Promise<void>
  loadMemoryStats: () => Promise<void>
}

export const usePipelineStore = create<PipelineStore>((set, get) => ({
  // ─── Navigation ───────────────────────────────────────────────────────
  currentView: 'home',
  setView: (view) => set({ currentView: view }),

  // ─── Dataset ──────────────────────────────────────────────────────────
  csvPath: null,
  datasetProfile: null,
  targetColumn: null,
  targetColumns: [],
  objective: '',
  goalMode: null,
  objectiveExplanation: null,
  isInterpretingObjective: false,
  setTargetColumn: (col) => set({ targetColumn: col }),
  setObjective: (val) => set({ objective: val }),

  // ─── Session ──────────────────────────────────────────────────────────
  currentSession: null,
  algorithm: null,
  algorithmMode: null,

  // ─── Pipeline Steps ───────────────────────────────────────────────────
  steps: [],
  plannedSteps: [],
  activeStepId: null,

  // ─── Chat ─────────────────────────────────────────────────────────────
  chatHistory: [],
  pendingProposal: null,

  // ─── AI Provider ──────────────────────────────────────────────────────
  provider: '9router',
  setProvider: (provider) => set({ provider }),

  // ─── Memory ───────────────────────────────────────────────────────────
  memoryStats: null,

  // ─── Loading / Error ──────────────────────────────────────────────────
  isLoading: false,
  error: null,
  clearError: () => set({ error: null }),

  // ─── Actions ──────────────────────────────────────────────────────────

  uploadCSV: async (path) => {
    set({ isLoading: true, error: null })
    try {
      const profile = await invoke<DatasetProfile>('cmd_upload_csv', { path })
      set({ csvPath: path, datasetProfile: profile })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  planPipeline: async (targetColumns, objective) => {
    set({ isLoading: true, error: null, plannedSteps: [] })
    try {
      const steps = await invoke<PlannedStep[]>('cmd_plan_pipeline', { targetColumns, objective })
      const withStatus = steps.map((s) => ({ ...s, status: 'pending' as StepStatus }))
      set({ plannedSteps: withStatus, targetColumns, targetColumn: targetColumns[0] ?? null })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  interpretObjective: async (objective) => {
    set({ isInterpretingObjective: true, error: null })
    try {
      const result = await invoke<ObjectiveResult>('cmd_interpret_objective', { objective })
      set({
        targetColumns: result.target_columns,
        targetColumn: result.target_columns[0] ?? null,
        goalMode: result.goal_mode,
        objective,
        objectiveExplanation: result.explanation,
      })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isInterpretingObjective: false })
    }
  },

  setPlannedSteps: (steps) => set({ plannedSteps: steps }),

  updateStepResult: (stepId, result) =>
    set((state) => ({
      plannedSteps: state.plannedSteps.map((s) =>
        s.id === stepId
          ? { ...s, status: result.success ? 'success' : 'failed', execution_result: result }
          : s
      ),
    })),

  updateStepDecision: (stepId, decision) =>
    set((state) => ({
      plannedSteps: state.plannedSteps.map((s) =>
        s.id === stepId ? { ...s, user_decision: decision } : s
      ),
    })),

  runStep: async (stepId, stepType) => {
    set({ isLoading: true, error: null })
    set((state) => ({
      plannedSteps: state.plannedSteps.map((s) =>
        s.id === stepId ? { ...s, status: 'running' } : s
      ),
    }))
    try {
      const result = await invoke<StepResult>('cmd_run_step', { stepId, stepType })
      if (result.new_profile) {
        set({ datasetProfile: result.new_profile })
      }
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId
            ? { ...s, status: result.success ? 'success' : 'failed', execution_result: result }
            : s
        ),
      }))
      return result
    } catch (e) {
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId ? { ...s, status: 'failed' } : s
        ),
      }))
      set({ error: String(e) })
      return null
    } finally {
      set({ isLoading: false })
    }
  },

  approveStep: async (stepId) => {
    try {
      await invoke('cmd_approve_step', { stepId })
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId ? { ...s, user_decision: 'approved' } : s
        ),
      }))
    } catch (e) {
      set({ error: String(e) })
    }
  },

  skipStep: async (stepId) => {
    try {
      await invoke('cmd_skip_step', { stepId })
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId ? { ...s, user_decision: 'skipped' } : s
        ),
      }))
    } catch (e) {
      set({ error: String(e) })
    }
  },

  sendChat: async (message) => {
    const { plannedSteps, targetColumns, goalMode } = get()
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: message,
      timestamp: new Date(),
    }
    set((state) => ({ chatHistory: [...state.chatHistory, userMsg] }))
    try {
      const stepsContext: StepContext[] = plannedSteps.map((s) => ({
        step_id: s.id,
        step_type: s.step_type,
        step_name: s.step_name,
        status: s.status,
        technique: null,
        user_decision: s.user_decision ?? null,
      }))
      const result = await invoke<ChatResult>('cmd_send_chat', {
        message,
        stepsContext,
        targetColumns,
        goalMode: goalMode ?? 'specific',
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
            intent: result.intent as 'regenerate_step' | 'objective_change',
          }
        })
      }
    } catch (e) {
      set({ error: String(e) })
    }
  },

  setPendingProposal: (proposal) => set({ pendingProposal: proposal }),

  regenerateStep: async (stepId, stepType, technique) => {
    try {
      const result = await invoke<RegenerateResult>('cmd_apply_chat_action', {
        stepId, stepType, technique,
      })
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId
            ? { ...s, status: 'pending' as StepStatus, generated_script: result.script, execution_result: undefined, user_decision: undefined }
            : s
        ),
        pendingProposal: null,
      }))
      return result
    } catch (e) {
      set({ error: String(e) })
      return null
    }
  },

  rerunStepAndCascade: async (stepId: string) => {
    const { plannedSteps, runStep } = get()
    const stepIndex = plannedSteps.findIndex(s => s.id === stepId)
    if (stepIndex === -1) return

    set({ isLoading: true, error: null })

    try {
      // Re-run current step
      const result = await runStep(stepId, plannedSteps[stepIndex].step_type)
      if (!result?.success) {
        set({ 
          error: `Step ${plannedSteps[stepIndex].step_name} failed. Cascade stopped.`,
          isLoading: false,
        })
        return
      }

      // Cascade to next steps
      for (let i = stepIndex + 1; i < plannedSteps.length; i++) {
        const nextStep = plannedSteps[i]
        
        // Skip if step was never executed
        if (!nextStep.execution_result) continue
        
        // Skip if user explicitly skipped this step
        if (nextStep.user_decision === 'skipped') continue

        // Re-run next step
        const nextResult = await runStep(nextStep.id, nextStep.step_type)
        if (!nextResult?.success) {
          set({ 
            error: `Cascade stopped at ${nextStep.step_name}`,
            isLoading: false,
          })
          break
        }
      }
      
      set({ isLoading: false })
    } catch (e) {
      set({ error: String(e), isLoading: false })
    }
  },

  resetPipeline: async () => {
    try {
      await invoke('cmd_end_python_session')
    } catch {
      // ignore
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
      algorithmMode: null,
      steps: [],
      plannedSteps: [],
      activeStepId: null,
      chatHistory: [],
      pendingProposal: null,
      error: null,
    })
  },

  loadMemoryStats: async () => {
    try {
      const stats = await invoke<MemoryStats>('cmd_get_memory_stats')
      set({ memoryStats: stats })
    } catch {
      // Belum diimplementasi di M0 — silent fail
    }
  },
}))
