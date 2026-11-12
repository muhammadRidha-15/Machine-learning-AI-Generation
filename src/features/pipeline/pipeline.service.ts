// filepath: src/features/pipeline/pipeline.service.ts
/**
 * Deep Pipeline Orchestrator Service
 * Encapsulates pipeline execution workflows, Tauri IPC calls, step status transitions,
 * cascade reruns, and custom step analysis.
 */

import { tauriInvoke } from '../../shared/utils/tauri'
import { generateLoadDataScript } from '../../stores/pipeline/datasetSlice'
import type {
  CustomStepAnalysisResult,
  DatasetProfile,
  PlannedStep,
  SecondaryFile,
  StepParameter,
  StepResult,
  StepStatus,
  StepType,
  UserDecision,
} from '../../types'
import type { PipelineStore } from '../../stores/pipeline/types'

type StoreSetter = (
  partial: Partial<PipelineStore> | ((state: PipelineStore) => Partial<PipelineStore>),
) => void
type StoreGetter = () => PipelineStore

export function createInitialLoadStep(
  datasetProfile: DatasetProfile,
  csvPath: string | null,
  secondaryFiles: SecondaryFile[] = [],
): PlannedStep {
  const [rows, cols] = datasetProfile.shape
  const script = generateLoadDataScript(csvPath, secondaryFiles)
  return {
    id: 'step-load-data-initial',
    step_type: 'load_data',
    step_name: 'Import & Load Data',
    step_order: 1,
    reason: 'Dataset telah dimuat ke memori session.',
    status: 'success',
    generated_script: script,
    execution_result: {
      success: true,
      stdout: '',
      stderr: '',
      output_csv_path: csvPath,
      new_profile: datasetProfile,
      execution_time_ms: 0,
      generated_script: script,
      provider_used: 'system',
      explanation: `Dataset berhasil dimuat: ${rows} baris, ${cols} kolom`,
    },
  }
}

export const PipelineOrchestrator = {
  _abortController: null as AbortController | null,

  stopPipeline(set: StoreSetter): void {
    if (this._abortController) {
      this._abortController.abort()
      this._abortController = null
    }
    set({ isLoading: false })
  },
  async planPipeline(
    targetColumns: string[],
    objective: string,
    get: StoreGetter,
    set: StoreSetter,
  ): Promise<void> {
    set({ isLoading: true, error: null })
    try {
      const { algorithm, trainingMode, multiModelCandidates, userOverrodeWarning, secondaryFiles, csvPath, plannedSteps: currentPlanned } = get()
      const customStepsToPreserve = currentPlanned.filter((s) => s.step_type === 'custom')

      const steps = await tauriInvoke<PlannedStep[]>('cmd_plan_pipeline', {
        targetColumns,
        objective,
        algorithm: algorithm || 'Tidak Spesifik',
        trainingMode,
        multiModelCandidates,
        userOverrodeWarning,
        secondaryFiles: secondaryFiles.map((f) => f.filePath),
      })

      let finalSteps = steps.map((s) => ({ ...s, status: 'pending' as StepStatus }))

      if (trainingMode === 'multi' && !finalSteps.some((s) => s.step_type === 'model_comparison')) {
        const trainIdx = finalSteps.findIndex((s) => s.step_type === 'training')
        const insertPos = trainIdx !== -1 ? trainIdx + 1 : finalSteps.length
        const candidateNames = multiModelCandidates.length > 0 ? multiModelCandidates.join(', ') : 'Kandidat Multi-Model'
        const comparisonStep: PlannedStep = {
          id: 'step-model-comparison',
          step_type: 'model_comparison',
          step_name: 'Perbandingan Model (Multi-Model)',
          step_order: insertPos,
          reason: `Evaluasi 5-fold cross-validation empiris pada ${candidateNames} untuk memilih model terbaik.`,
          status: 'pending' as StepStatus,
          parameters: [
            {
              key: 'candidates',
              label: 'Kandidat Algoritma',
              description: 'Daftar algoritma yang dievaluasi dalam 5-Fold Cross Validation',
              param_type: 'list',
              value: multiModelCandidates,
              default: multiModelCandidates,
              options: multiModelCandidates,
            },
          ],
        }
        finalSteps.splice(insertPos, 0, comparisonStep)
        finalSteps.forEach((s, idx) => {
          s.step_order = idx
        })
      }

      if (customStepsToPreserve.length > 0) {
        for (const custStep of customStepsToPreserve) {
          if (!finalSteps.some((s) => s.id === custStep.id)) {
            const insertPos = Math.min(custStep.step_order, finalSteps.length)
            finalSteps.splice(insertPos, 0, custStep)
          }
        }
        finalSteps.forEach((s, idx) => {
          s.step_order = idx
        })
      }

      if (secondaryFiles.length > 0) {
        const loadStep = finalSteps.find((s) => s.step_type === 'load_data')
        if (loadStep) {
          const script = generateLoadDataScript(csvPath, secondaryFiles)
          loadStep.generated_script = script

          try {
            await tauriInvoke('cmd_save_step_script', {
              stepId: loadStep.id,
              script,
            })
          } catch (e) {
            console.error('Gagal update script load_data ke DB:', e)
          }
        }
      }

      set({ plannedSteps: finalSteps, targetColumns, targetColumn: targetColumns[0] ?? null })
      get().recordPersistedMutation()
    } catch (e) {
      set({ error: String(e) })
    } finally {
      set({ isLoading: false })
    }
  },

  async runStep(
    stepId: string,
    stepType: string,
    get: StoreGetter,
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
      get().recordPersistedMutation()

      if (!result.success) {
        const stepName = get().plannedSteps.find((s) => s.id === stepId)?.step_name || 'Step'
        const errMsg = result.stderr || 'Execution failed.'
        void get().sendChat(`Terjadi error pada step '${stepName}': ${errMsg}. Mohon berikan perbaikan kode atau langkah tambahan yang diperlukan.`)
      }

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

      const stepName = get().plannedSteps.find((s) => s.id === stepId)?.step_name || 'Step'
      void get().sendChat(`Terjadi error pada step '${stepName}': ${errStr}. Mohon berikan perbaikan kode atau langkah tambahan yang diperlukan.`)
      return null
    } finally {
      set({ isLoading: false })
    }
  },

  async resetSessionKernel(get: StoreGetter, set: StoreSetter): Promise<boolean> {
    set({ isLoading: true, error: null })
    try {
      await tauriInvoke('cmd_reset_session_kernel')
      set((state) => ({
        plannedSteps: state.plannedSteps.map((step) =>
          step.step_type === 'load_data'
            ? step
            : { ...step, status: 'pending', execution_result: undefined, user_decision: undefined },
        ),
      }))
      get().recordPersistedMutation()
      return true
    } catch (error) {
      set({ error: String(error) })
      return false
    } finally {
      set({ isLoading: false })
    }
  },

  async approveStep(stepId: string, get: StoreGetter, set: StoreSetter): Promise<void> {
    try {
      await tauriInvoke('cmd_approve_step', { stepId })
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId ? { ...s, user_decision: 'approved' as UserDecision } : s,
        ),
      }))
      get().recordPersistedMutation()
    } catch (e) {
      set({ error: String(e) })
    }
  },

  async skipStep(stepId: string, get: StoreGetter, set: StoreSetter): Promise<void> {
    try {
      await tauriInvoke('cmd_skip_step', { stepId })
      set((state) => ({
        plannedSteps: state.plannedSteps.map((s) =>
          s.id === stepId ? { ...s, user_decision: 'skipped' as UserDecision } : s,
        ),
      }))
      get().recordPersistedMutation()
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

    this._abortController = new AbortController()
    const signal = this._abortController.signal

    set({ isLoading: true, error: null })

    try {
      const result = await runStep(stepId, plannedSteps[stepIndex].step_type)
      if (signal.aborted) {
        set({ isLoading: false })
        return
      }
      if (!result?.success) {
        set({
          error: `Step ${plannedSteps[stepIndex].step_name} failed. Cascade stopped.`,
          isLoading: false,
        })
        return
      }

      for (let i = stepIndex + 1; i < get().plannedSteps.length; i++) {
        if (signal.aborted) break
        const nextStep = get().plannedSteps[i]
        if (!nextStep) break
        const hasGenerated = Boolean(nextStep.generated_script?.trim()) || Boolean(nextStep.execution_result)
        if (!hasGenerated) continue
        if (nextStep.user_decision === 'skipped' || nextStep.status === 'skipped') continue

        const nextResult = await runStep(nextStep.id, nextStep.step_type)
        if (signal.aborted) break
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
      if (!signal.aborted) {
        set({ error: String(e), isLoading: false })
      } else {
        set({ isLoading: false })
      }
    } finally {
      this._abortController = null
    }
  },

  async runAllSteps(
    get: StoreGetter,
    set: StoreSetter,
  ): Promise<void> {
    const { plannedSteps, runStep } = get()
    if (plannedSteps.length === 0) return

    this._abortController = new AbortController()
    const signal = this._abortController.signal

    set({ isLoading: true, error: null })

    try {
      for (let i = 0; i < plannedSteps.length; i++) {
        if (signal.aborted) break
        const currentSteps = get().plannedSteps
        const step = currentSteps[i]
        if (!step) break

        if (step.user_decision === 'skipped' || step.status === 'skipped') {
          continue
        }

        const result = await runStep(step.id, step.step_type)
        if (signal.aborted) break
        if (!result || !result.success) {
          set({
            error: `Eksekusi otomatis terhenti di step "${step.step_name}".`,
            isLoading: false,
          })
          return
        }
      }
    } catch (e) {
      if (!signal.aborted) {
        set({ error: String(e) })
      }
    } finally {
      this._abortController = null
      set({ isLoading: false })
    }
  },

  async insertStep(
    stepData: {
      step_type: string
      step_name: string
      target_position: number
      generated_script?: string
      reason?: string
    },
    get: StoreGetter,
    set: StoreSetter,
  ): Promise<PlannedStep | null> {
    try {
      const newStep = await tauriInvoke<PlannedStep>('cmd_insert_step', {
        stepType: stepData.step_type,
        stepName: stepData.step_name,
        targetPosition: stepData.target_position,
        reason: stepData.reason ?? null,
      })

      if (stepData.generated_script && newStep && newStep.id) {
        await tauriInvoke('cmd_save_step_script', {
          stepId: newStep.id,
          script: stepData.generated_script,
        })
      }

      let { plannedSteps, steps, csvPath, secondaryFiles, datasetProfile } = get()
      if (plannedSteps.length === 0 && csvPath) {
        const loadScript = generateLoadDataScript(csvPath, secondaryFiles)
        const initialLoad: PlannedStep = {
          id: 'step-load-data-initial',
          step_type: 'load_data',
          step_name: 'Import & Load Data',
          step_order: 0,
          reason: 'Memuat file dataset ke dalam memory untuk diproses.',
          generated_script: loadScript,
          status: 'success',
          execution_result: {
            success: true,
            stdout: '',
            stderr: '',
            output_csv_path: csvPath,
            new_profile: datasetProfile,
            execution_time_ms: 0,
            generated_script: loadScript,
            provider_used: 'system',
          },
        }
        plannedSteps = [initialLoad]
      }

      const targetPos = typeof newStep.step_order === 'number' ? newStep.step_order : stepData.target_position
      const pos = Math.max(1, Math.min(targetPos, plannedSteps.length))

      const defaultReason = stepData.step_type === 'merge_data'
        ? 'Menggabungkan dataset utama (df) dan dataset sekunder menjadi satu dataset utuh.'
        : 'Langkah tambahan penyesuaian data.'

      const newPlannedStep: PlannedStep = {
        id: newStep.id,
        step_type: newStep.step_type,
        step_name: newStep.step_name,
        step_order: pos,
        reason: stepData.reason || newStep.reason || defaultReason,
        generated_script: stepData.generated_script ?? newStep.generated_script,
        status: 'pending',
      }

      const updatedPlanned = [...plannedSteps]
      updatedPlanned.splice(pos, 0, newPlannedStep)
      updatedPlanned.forEach((s, idx) => {
        s.step_order = idx
      })

      // Reset kernel session & invalidate subsequent steps if any step after pos was executed
      const hasExecutedSubsequent = plannedSteps.slice(pos).some((s) => s.execution_result || s.status === 'success' || s.status === 'failed')
      if (hasExecutedSubsequent) {
        await tauriInvoke('cmd_reset_session_kernel')
        updatedPlanned.forEach((s, idx) => {
          if (idx >= pos && idx !== pos) {
            s.status = 'pending'
            s.execution_result = undefined
            s.user_decision = undefined
          }
        })
      }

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
      get().recordPersistedMutation()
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
      const delIndex = plannedSteps.findIndex((s) => s.id === stepId)
      const hasExecutedSubsequent = delIndex !== -1 && plannedSteps.slice(delIndex).some((s) => s.execution_result || s.status === 'success' || s.status === 'failed')

      const updatedPlanned = plannedSteps
        .filter((s) => s.id !== stepId)
        .map((s, idx) => ({ ...s, step_order: idx }))

      if (hasExecutedSubsequent) {
        await tauriInvoke('cmd_reset_session_kernel')
        updatedPlanned.forEach((s, idx) => {
          if (idx >= delIndex) {
            s.status = 'pending'
            s.execution_result = undefined
            s.user_decision = undefined
          }
        })
      }

      const updatedSteps = steps
        .filter((s) => s.id !== stepId)
        .map((s, idx) => ({ ...s, step_order: idx }))

      set({ plannedSteps: updatedPlanned, steps: updatedSteps })
      get().recordPersistedMutation()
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
    targetPosition?: number,
  ): Promise<void> {
    const { plannedSteps } = get()
    const pos = typeof targetPosition === 'number' ? targetPosition : plannedSteps.length
    const defaultTemplate = `# Custom Step: ${name}\n# Variabel 'df' (pandas.DataFrame) telah dimuat dari step sebelumnya\n\n# Tulis kode transformasi Anda di sini:\n# contoh: df['new_feature'] = 1\n`

    if (mode === 'custom') {
      await get().insertStep({
        step_type: 'custom',
        step_name: name,
        target_position: pos,
        generated_script: defaultTemplate,
        reason: instruction || undefined,
      })
      return
    }

    set({ isLoading: true })
    try {
      const inserted = await get().insertStep({
        step_type: 'custom',
        step_name: name,
        target_position: pos,
        generated_script: defaultTemplate,
        reason: instruction || undefined,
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
      get().recordPersistedMutation()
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
      get().recordPersistedMutation()
    } catch (e) {
      set({ error: String(e) })
    }
  },
}
