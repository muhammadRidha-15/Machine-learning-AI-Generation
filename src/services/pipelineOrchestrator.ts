// filepath: src/services/pipelineOrchestrator.ts
/**
 * Deep Pipeline Orchestrator Service
 * Encapsulates pipeline execution workflows, Tauri IPC calls, step status transitions,
 * cascade reruns, and custom step analysis.
 */

import { tauriInvoke } from '../shared/utils/tauri'
import type {
  CustomStepAnalysisResult,
  PlannedStep,
  StepParameter,
  StepResult,
  StepStatus,
  StepType,
  UserDecision,
} from '../types'
import type { PipelineStore } from '../stores/pipeline/types'

type StoreSetter = (
  partial: Partial<PipelineStore> | ((state: PipelineStore) => Partial<PipelineStore>),
) => void
type StoreGetter = () => PipelineStore

export const PipelineOrchestrator = {
  async planPipeline(
    targetColumns: string[],
    objective: string,
    get: StoreGetter,
    set: StoreSetter,
  ): Promise<void> {
    set({ isLoading: true, error: null, plannedSteps: [] })
    try {
      const { algorithm, userOverrodeWarning } = get()
      const steps = await tauriInvoke<PlannedStep[]>('cmd_plan_pipeline', {
        targetColumns,
        objective,
        algorithm: algorithm || 'Tidak Spesifik',
        userOverrodeWarning,
      })
      const withStatus = steps.map((s) => ({ ...s, status: 'pending' as StepStatus }))
      set({ plannedSteps: withStatus, targetColumns, targetColumn: targetColumns[0] ?? null })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  async runStep(
    stepId: string,
    stepType: string,
    set: StoreSetter,
  ): Promise<StepResult | null> {
    set({ isLoading: true, error: null })
    set((state) => ({
      plannedSteps: state.plannedSteps.map((s) =>
        s.id === stepId ? { ...s, status: 'running' } : s,
      ),
    }))
    try {
      const result = await tauriInvoke<StepResult>('cmd_run_step', { stepId, stepType })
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
            : s,
        ),
      }))
      return result
    } catch (e) {
      const errStr = String(e)
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId
            ? {
                ...s,
                status: 'failed' as StepStatus,
                execution_result: {
                  success: false,
                  stdout: '',
                  stderr: errStr,
                  output_csv_path: null,
                  new_profile: null,
                  execution_time_ms: 0,
                  generated_script: s.generated_script || '',
                  provider_used: 'system',
                },
              }
            : s,
        ),
      }))
      set({ error: errStr })
      return null
    } finally {
      set({ isLoading: false })
    }
  },

  async approveStep(stepId: string, set: StoreSetter): Promise<void> {
    try {
      await tauriInvoke('cmd_approve_step', { stepId })
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId ? { ...s, user_decision: 'approved' as UserDecision } : s,
        ),
      }))
    } catch (e) {
      set({ error: String(e) })
    }
  },

  async skipStep(stepId: string, set: StoreSetter): Promise<void> {
    try {
      await tauriInvoke('cmd_skip_step', { stepId })
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId ? { ...s, user_decision: 'skipped' as UserDecision } : s,
        ),
      }))
    } catch (e) {
      set({ error: String(e) })
    }
  },

  async rerunStepAndCascade(
    stepId: string,
    get: StoreGetter,
    set: StoreSetter,
  ): Promise<void> {
    const { plannedSteps, runStep } = get()
    const stepIndex = plannedSteps.findIndex((s) => s.id === stepId)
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

  async insertStep(
    stepData: {
      step_type: string
      step_name: string
      target_position: number
      generated_script?: string
    },
    get: StoreGetter,
    set: StoreSetter,
  ): Promise<PlannedStep | null> {
    try {
      const newStep = await tauriInvoke<PlannedStep>('cmd_insert_step', {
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

  async deleteStep(stepId: string, get: StoreGetter, set: StoreSetter): Promise<void> {
    try {
      await tauriInvoke('cmd_delete_step', { stepId })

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

  async addCustomStep(
    name: string,
    mode: 'custom' | 'ai_generate',
    instruction: string | undefined,
    get: StoreGetter,
    set: StoreSetter,
  ): Promise<void> {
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

      const generated = await tauriInvoke<PlannedStep>('cmd_generate_custom_step_script', {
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
          : s,
      )
      set({ plannedSteps: updated })
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  async analyzeCustomStep(
    stepId: string,
    stepName: string,
    script: string,
    instruction: string | undefined,
    set: StoreSetter,
  ): Promise<CustomStepAnalysisResult | null> {
    set({ isLoading: true, error: null })
    try {
      const result = await tauriInvoke<CustomStepAnalysisResult>('cmd_analyze_custom_step', {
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

  async saveStepScript(
    stepId: string,
    script: string,
    get: StoreGetter,
    set: StoreSetter,
  ): Promise<void> {
    try {
      const updatedParams = await tauriInvoke<StepParameter[] | null>('cmd_save_step_script', {
        stepId,
        script,
      })
      const { plannedSteps: currentPlanned } = get()
      const updated = currentPlanned.map((s) =>
        s.id === stepId
          ? {
              ...s,
              generated_script: script,
              parameters: updatedParams ?? s.parameters,
            }
          : s,
      )
      set({ plannedSteps: updated })
    } catch (e) {
      set({ error: String(e) })
    }
  },
}
