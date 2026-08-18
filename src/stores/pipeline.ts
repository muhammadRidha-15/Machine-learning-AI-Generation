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
  PlanMode,
  RecommendedAlgorithm,
  StepType,
  CustomStepAnalysisResult,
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

  // ─── Plan Mode ────────────────────────────────────────────────────────
  planMode: PlanMode
  algorithmRecommendation: RecommendedAlgorithm | null
  algorithmValidationResult: string | null
  isValidatingAlgorithm: boolean
  isRecommendingAlgorithm: boolean
  userOverrodeWarning: boolean

  setPlanMode: (mode: PlanMode) => void
  setSelectedAlgorithm: (algo: string | null) => void
  recommendAlgorithm: () => Promise<void>
  validateAlgorithm: (algo: string) => Promise<boolean>
  overrideWarning: () => void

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
  insertStep: (stepData: { step_type: string; step_name: string; target_position: number; generated_script?: string }) => Promise<PlannedStep | null>
  deleteStep: (stepId: string) => Promise<void>
  addCustomStep: (name: string, mode: 'custom' | 'ai_generate', instruction?: string) => Promise<void>
  customStepReview: { stepId: string; stepName: string; result: CustomStepAnalysisResult } | null
  analyzeCustomStep: (stepId: string, stepName: string, script: string, instruction?: string) => Promise<CustomStepAnalysisResult | null>
  saveCustomStepScript: (stepId: string, script: string) => Promise<void>
  clearCustomStepReview: () => void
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

  // ─── Plan Mode ────────────────────────────────────────────────────────
  planMode: 'not_selected',
  algorithmRecommendation: null,
  algorithmValidationResult: null,
  isValidatingAlgorithm: false,
  isRecommendingAlgorithm: false,
  userOverrodeWarning: false,

  setPlanMode: (mode) => set({ planMode: mode }),
  setSelectedAlgorithm: (algo) => set({ algorithm: algo }),

  recommendAlgorithm: async () => {
    const { objective, targetColumn, datasetProfile, algorithmRecommendation } = get()
    const objectiveText = objective || (targetColumn ? `Prediksi kolom ${targetColumn}` : 'Analisis dataset')

    // Jika belum ada rekomendasi sama sekali, pasang fallback instan dulu
    if (!algorithmRecommendation && datasetProfile) {
      const fallbackAlgo = datasetProfile.problem_type === 'classification'
        ? 'Random Forest'
        : datasetProfile.problem_type === 'regression'
        ? 'Linear Regression'
        : 'Random Forest'

      set({
        algorithmRecommendation: {
          algorithm: fallbackAlgo,
          confidence: 'Tinggi',
          explanation: `Rekomendasi instan untuk tugas ${datasetProfile.problem_type ?? 'machine learning'}.`
        },
        algorithm: fallbackAlgo,
      })
    }

    set({ isRecommendingAlgorithm: true })
    try {
      const rec = await invoke<RecommendedAlgorithm>('cmd_recommend_algorithm', { objective: objectiveText })
      set({ algorithmRecommendation: rec, algorithm: rec.algorithm, isRecommendingAlgorithm: false })
    } catch (e) {
      console.warn('Silent AI recommendation fallback:', e)
      set({ isRecommendingAlgorithm: false })
    }
  },

  validateAlgorithm: async (algo: string) => {
    set({ isValidatingAlgorithm: true, algorithmValidationResult: null })
    try {
      const result = await invoke<string>('cmd_validate_algorithm', { algorithm: algo })
      const isOk = result.trim().toUpperCase() === 'OK'
      set({ algorithmValidationResult: result, isValidatingAlgorithm: false })
      return isOk
    } catch (e) {
      set({ isValidatingAlgorithm: false })
      console.error('validateAlgorithm error:', e)
      return false
    }
  },

  overrideWarning: () => set({ userOverrodeWarning: true }),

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
      const initialTarget = profile.target_candidates && profile.target_candidates.length > 0 ? profile.target_candidates[0] : null
      const initialTargets = initialTarget ? [initialTarget] : []

      const defaultAlgo = profile.problem_type === 'classification'
        ? 'Random Forest'
        : profile.problem_type === 'regression'
        ? 'Linear Regression'
        : 'Random Forest'

      const defaultRecommendation: RecommendedAlgorithm = {
        algorithm: defaultAlgo,
        confidence: 'Tinggi',
        explanation: `Rekomendasi instan untuk tugas ${profile.problem_type ?? 'machine learning'} berdasarkan profil dataset.`
      }

      set({
        csvPath: path,
        datasetProfile: profile,
        targetColumn: initialTarget,
        targetColumns: initialTargets,
        objective: '',
        goalMode: null,
        objectiveExplanation: null,
        isInterpretingObjective: false,
        algorithm: defaultAlgo,
        planMode: 'auto',
        algorithmRecommendation: defaultRecommendation,
        algorithmValidationResult: null,
        isRecommendingAlgorithm: false,
        userOverrodeWarning: false,
        plannedSteps: [],
        steps: [],
        activeStepId: null,
        chatHistory: [],
        pendingProposal: null,
      })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  planPipeline: async (targetColumns, objective) => {
    set({ isLoading: true, error: null, plannedSteps: [] })
    try {
      const { algorithm, userOverrodeWarning } = get()
      const steps = await invoke<PlannedStep[]>('cmd_plan_pipeline', {
        targetColumns,
        objective,
        algorithm: algorithm || 'Tidak Spesifik',
        userOverrodeWarning
      })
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
      // Trigger update rekomendasi algoritma berdasarkan objective baru
      get().recommendAlgorithm()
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
            ? {
                ...s,
                status: result.success ? 'success' : 'failed',
                generated_script: result.generated_script || s.generated_script,
                execution_result: result,
              }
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
            step_name: result.step_name,
            target_position: result.target_position,
            intent: result.intent as 'regenerate_step' | 'objective_change' | 'add_step' | 'delete_step',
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

  insertStep: async (stepData) => {
    try {
      const newStep = await invoke<PlannedStep>('cmd_insert_step', {
        stepType: stepData.step_type,
        stepName: stepData.step_name,
        targetPosition: stepData.target_position,
      })

      const { plannedSteps, steps } = get()
      const pos = Math.max(0, Math.min(stepData.target_position, plannedSteps.length))

      const newPlannedStep: PlannedStep = {
        id: newStep.id,
        step_type: newStep.step_type,
        step_name: newStep.step_name,
        step_order: pos,
        reason: newStep.reason || 'Step tambahan user',
        generated_script: stepData.generated_script ?? newStep.generated_script,
        status: 'pending',
      }

      const updatedPlanned = [...plannedSteps]
      updatedPlanned.splice(pos, 0, newPlannedStep)
      updatedPlanned.forEach((s, idx) => {
        s.step_order = idx
      })

      const updatedSteps = [...steps]
      updatedSteps.splice(pos, 0, {
        id: newStep.id,
        step_type: newStep.step_type as StepType,
        step_name: newStep.step_name,
        step_order: pos,
        status: 'pending',
      })
      updatedSteps.forEach((s, idx) => {
        s.step_order = idx
      })

      set({ plannedSteps: updatedPlanned, steps: updatedSteps })
      return newPlannedStep
    } catch (e) {
      set({ error: String(e) })
      return null
    }
  },

  deleteStep: async (stepId) => {
    try {
      await invoke('cmd_delete_step', { stepId })

      const { plannedSteps, steps } = get()
      const updatedPlanned = plannedSteps
        .filter((s) => s.id !== stepId)
        .map((s, idx) => ({ ...s, step_order: idx }))

      const updatedSteps = steps
        .filter((s) => s.id !== stepId)
        .map((s, idx) => ({ ...s, step_order: idx }))

      set({ plannedSteps: updatedPlanned, steps: updatedSteps })
    } catch (e) {
      set({ error: String(e) })
    }
  },

  addCustomStep: async (name, mode, instruction) => {
    const { plannedSteps } = get()
    const defaultTemplate = `# Custom Step: ${name}\n# Variabel 'df' (pandas.DataFrame) telah dimuat dari step sebelumnya\n\n# Tulis kode transformasi Anda di sini:\n# contoh: df['new_feature'] = 1\n`

    if (mode === 'custom') {
      await get().insertStep({
        step_type: 'custom',
        step_name: name,
        target_position: plannedSteps.length,
        generated_script: defaultTemplate,
      })
      return
    }

    set({ isLoading: true })
    try {
      const inserted = await get().insertStep({
        step_type: 'custom',
        step_name: name,
        target_position: plannedSteps.length,
        generated_script: defaultTemplate,
      })

      if (!inserted) return

      const generated = await invoke<PlannedStep>('cmd_generate_custom_step_script', {
        stepId: inserted.id,
        stepName: name,
        instruction: instruction || name,
      })

      const { plannedSteps: currentPlanned } = get()
      const updated = currentPlanned.map((s) =>
        s.id === inserted.id
          ? {
              ...s,
              generated_script: generated.generated_script,
              reason: generated.reason,
            }
          : s
      )
      set({ plannedSteps: updated })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  customStepReview: null,

  analyzeCustomStep: async (stepId: string, stepName: string, script: string, instruction?: string) => {
    set({ isLoading: true, error: null })
    try {
      const result = await invoke<CustomStepAnalysisResult>('cmd_analyze_custom_step', {
        stepId,
        stepName,
        script,
        instruction: instruction || null,
      })
      set({ customStepReview: { stepId, stepName, result } })
      return result
    } catch (e) {
      set({ error: String(e) })
      return null
    } finally {
      set({ isLoading: false })
    }
  },

  saveCustomStepScript: async (stepId: string, script: string) => {
    try {
      await invoke('cmd_save_custom_step_script', { stepId, script })
      const { plannedSteps: currentPlanned } = get()
      const updated = currentPlanned.map((s) =>
        s.id === stepId
          ? {
              ...s,
              generated_script: script,
            }
          : s
      )
      set({ plannedSteps: updated })
    } catch (e) {
      set({ error: String(e) })
    }
  },

  clearCustomStepReview: () => {
    set({ customStepReview: null })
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
      planMode: 'not_selected',
      algorithmRecommendation: null,
      algorithmValidationResult: null,
      isRecommendingAlgorithm: false,
      userOverrodeWarning: false,
      steps: [],
      plannedSteps: [],
      activeStepId: null,
      chatHistory: [],
      pendingProposal: null,
      customStepReview: null,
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
