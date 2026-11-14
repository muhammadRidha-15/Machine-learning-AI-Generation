import { tauriInvoke } from '../../shared/utils/tauri'
import type { DatasetProfile, PlannedStep } from '../../types'
import type { ObjectiveSpec } from './interview.types'

export interface AlgorithmChangeContext {
  session_id: string
  fingerprint: string
  training_started: boolean | null
}

export interface AlgorithmChangeResult {
  spec: ObjectiveSpec
  steps: PlannedStep[]
  profile: DatasetProfile
  reset_required: boolean
}

export interface PipelinePreviewResult {
  spec: ObjectiveSpec
  steps: PlannedStep[]
  context: AlgorithmChangeContext
}

export const previewPipeline = (spec: ObjectiveSpec, context: AlgorithmChangeContext, secondaryFiles: string[], userOverrodeWarning: boolean) =>
  tauriInvoke<PipelinePreviewResult>('cmd_preview_pipeline', {
    sessionId: context.session_id, fingerprint: context.fingerprint, spec, secondaryFiles, userOverrodeWarning,
  })

export const getAlgorithmChangeContext = () =>
  tauriInvoke<AlgorithmChangeContext>('cmd_algorithm_change_context')

export const applyAlgorithmChange = (spec: ObjectiveSpec, context: AlgorithmChangeContext, confirmed: boolean) =>
  tauriInvoke<AlgorithmChangeResult>('cmd_apply_algorithm_change', {
    sessionId: context.session_id, fingerprint: context.fingerprint, spec, confirmed,
  })
