import { invoke } from '@tauri-apps/api/core'
import type { StateCreator } from 'zustand'
import type { CustomStepAnalysisResult, PlannedStep, StepParameter, StepResult, StepStatus, StepType } from '../../types'
import type { PipelineStore, StepSlice } from './types'

export const createStepSlice: StateCreator<
  PipelineStore,
  [],
  [],
  StepSlice
> = (set, get) => ({
  steps: [],
  plannedSteps: [],
  activeStepId: null,
  isLoading: false,
  error: null,
  customStepReview: null,
  clearError: () => set({ error: null }),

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

  rerunStepAndCascade: async (stepId: string) => {
    const { plannedSteps, runStep } = get()
    const stepIndex = plannedSteps.findIndex(s => s.id === stepId)
    if (stepIndex === -1) return

    set({ isLoading: true, error: null })

    try {
      const result = await runStep(stepId, plannedSteps[stepIndex].step_type)
      if (!result?.success) {
        set({
          error: `Step ${plannedSteps[stepIndex].step_name} failed. Cascade stopped.`,
          isLoading: false,
        })
        return
      }

      for (let i = stepIndex + 1; i < plannedSteps.length; i++) {
        const nextStep = plannedSteps[i]
        if (!nextStep.execution_result) continue
        if (nextStep.user_decision === 'skipped') continue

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

  saveStepScript: async (stepId: string, script: string) => {
    try {
      const updatedParams = await invoke<StepParameter[] | null>('cmd_save_step_script', { stepId, script })
      const { plannedSteps: currentPlanned } = get()
      const updated = currentPlanned.map((s) =>
        s.id === stepId
          ? {
              ...s,
              generated_script: script,
              parameters: updatedParams ?? s.parameters,
            }
          : s
      )
      set({ plannedSteps: updated })
    } catch (e) {
      set({ error: String(e) })
    }
  },

  saveCustomStepScript: async (stepId: string, script: string) => {
    await get().saveStepScript(stepId, script)
  },

  clearCustomStepReview: () => {
    set({ customStepReview: null })
  },
})
