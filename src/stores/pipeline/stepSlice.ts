import type { StateCreator } from 'zustand'
import { PipelineOrchestrator } from '../../features/pipeline/pipeline.service'
import { tauriInvoke } from '../../shared/utils/tauri'
import type { RegenerateResult, StepStatus } from '../../types'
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
  loadingMessage: null,
  setLoading: (isLoading, message) => set({ isLoading, loadingMessage: isLoading ? message ?? null : null }),
  error: null,
  regeneratingStepIds: [],
  customStepReview: null,

  clearError: () => set({ error: null }),
  setPlannedSteps: (steps) => {
    set({ plannedSteps: steps })
    get().recordPersistedMutation()
  },

  updateStepResult: (stepId, result) => {
    set((state) => ({
      plannedSteps: state.plannedSteps.map((s) =>
        s.id === stepId
          ? { ...s, status: result.success ? 'success' : 'failed', execution_result: result }
          : s,
      ),
    }))
    get().recordPersistedMutation()
  },

  updateStepDecision: (stepId, decision) => {
    set((state) => ({
      plannedSteps: state.plannedSteps.map((s) =>
        s.id === stepId ? { ...s, user_decision: decision } : s,
      ),
    }))
    get().recordPersistedMutation()
  },

  planPipeline: (targetColumns, objective) =>
    PipelineOrchestrator.planPipeline(targetColumns, objective, get, set),

  runStep: (stepId, stepType) => PipelineOrchestrator.runStep(stepId, stepType, get, set),

  resetSessionKernel: () => PipelineOrchestrator.resetSessionKernel(get, set),

  approveStep: (stepId) => PipelineOrchestrator.approveStep(stepId, get, set),

  skipStep: (stepId) => PipelineOrchestrator.skipStep(stepId, get, set),

  rerunStepAndCascade: (stepId) => PipelineOrchestrator.rerunStepAndCascade(stepId, get, set),

  runAllSteps: () => PipelineOrchestrator.runAllSteps(get, set),

  stopPipeline: () => PipelineOrchestrator.stopPipeline(set),

  insertStep: (stepData) => PipelineOrchestrator.insertStep(stepData, get, set),

  deleteStep: (stepId) => PipelineOrchestrator.deleteStep(stepId, get, set),

  addCustomStep: (name, mode, instruction, targetPosition) =>
    PipelineOrchestrator.addCustomStep(name, mode, instruction, get, set, targetPosition),

  analyzeCustomStep: (stepId, stepName, script, instruction) =>
    PipelineOrchestrator.analyzeCustomStep(stepId, stepName, script, instruction, set),

  saveStepScript: (stepId, script) =>
    PipelineOrchestrator.saveStepScript(stepId, script, get, set),

  saveCustomStepScript: async (stepId, script) => {
    await get().saveStepScript(stepId, script)
  },

  clearCustomStepReview: () => {
    set({ customStepReview: null })
  },

  regenerateStep: async (stepId, stepType, technique, _instruction, parameters) => {
    set((state) => ({
      regeneratingStepIds: state.regeneratingStepIds.includes(stepId)
        ? state.regeneratingStepIds
        : [...state.regeneratingStepIds, stepId],
    }))
    try {
      const result = await tauriInvoke<RegenerateResult>('cmd_regenerate_step', {
        stepId,
        stepType,
        technique,
        parameters,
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
            : s,
        ),
      }))
      get().recordPersistedMutation()
      return result
    } catch (e) {
      set({ error: String(e) })
      return null
    } finally {
      set((state) => ({
        regeneratingStepIds: state.regeneratingStepIds.filter((id) => id !== stepId),
      }))
    }
  },
})
