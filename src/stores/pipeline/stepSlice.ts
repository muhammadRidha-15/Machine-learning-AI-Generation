import type { StateCreator } from 'zustand'
import { PipelineOrchestrator } from '../../features/pipeline/pipeline.service'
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
  setPlannedSteps: (steps) => set({ plannedSteps: steps }),

  updateStepResult: (stepId, result) =>
    set((state) => ({
      plannedSteps: state.plannedSteps.map((s) =>
        s.id === stepId
          ? { ...s, status: result.success ? 'success' : 'failed', execution_result: result }
          : s,
      ),
    })),

  updateStepDecision: (stepId, decision) =>
    set((state) => ({
      plannedSteps: state.plannedSteps.map((s) =>
        s.id === stepId ? { ...s, user_decision: decision } : s,
      ),
    })),

  planPipeline: (targetColumns, objective) =>
    PipelineOrchestrator.planPipeline(targetColumns, objective, get, set),

  runStep: (stepId, stepType) => PipelineOrchestrator.runStep(stepId, stepType, get, set),

  approveStep: (stepId) => PipelineOrchestrator.approveStep(stepId, set),

  skipStep: (stepId) => PipelineOrchestrator.skipStep(stepId, set),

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
})
