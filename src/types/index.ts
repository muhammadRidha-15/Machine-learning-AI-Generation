// ─── Utility Types ────────────────────────────────────────────────────────

import type { ValueOf } from './utils'
export type { ValueOf, ReadonlyDeep, NonEmptyArray, ConstValues } from './utils'

// ─── Dataset & Profiling ───────────────────────────────────────────────────

export interface DatasetProfile {
  shape: [number, number]           // [rows, cols]
  columns: string[]
  dtypes: Record<string, string>
  missing_values: Record<string, number>
  missing_ratio: Record<string, number>
  numeric_cols: string[]
  categorical_cols: string[]
  unique_counts: Record<string, number>
  sample: Record<string, unknown>[]
  problem_type: 'classification' | 'regression' | 'clustering' | null
  target_candidates: string[]
}

// ─── Pipeline ─────────────────────────────────────────────────────────────

export type StepType =
  | 'drop_irrelevant'
  | 'missing_values'
  | 'missing_numeric'
  | 'missing_categorical'
  | 'drop_high_missing'
  | 'encoding'
  | 'scaling'
  | 'outlier'
  | 'outlier_removal'
  | 'feature_selection'
  | 'class_balancing'
  | 'train_test_split'
  | 'training'
  | 'evaluation'

export type StepStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped'

export type UserDecision = 'approved' | 'skipped' | 'rejected'

export interface StepResult {
  success: boolean
  stdout: string
  stderr: string
  output_csv_path: string | null
  new_profile: DatasetProfile | null
  execution_time_ms: number
  generated_script: string
  provider_used: string
  explanation?: string
}

export interface Step {
  id: string
  step_type: StepType
  step_name: string
  step_order: number
  status: StepStatus
  generated_script?: string
  execution_result?: StepResult
  user_decision?: UserDecision
}

export interface PlannedStep {
  id: string
  step_type: string
  step_name: string
  step_order: number
  reason: string
  status: StepStatus
  generated_script?: string
  execution_result?: StepResult
  user_decision?: UserDecision
}

// ─── Session ──────────────────────────────────────────────────────────────

export interface Session {
  id: string
  dataset_name: string
  problem_type: 'classification' | 'regression' | 'clustering' | null
  algorithm: string | null
  algorithm_mode: 'auto' | 'manual' | null
  status: 'active' | 'completed' | 'abandoned'
  final_accuracy: number | null
}

// ─── Chat ─────────────────────────────────────────────────────────────────

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
  related_step_id?: string
  provider_used?: string
}

// ─── AI Provider ──────────────────────────────────────────────────────────

export type AIProvider = 'antigravity' | 'gemini' | '9router'

export interface MemoryStats {
  procedural: number
  episodic: number
  failures: number
}

// ─── UI State ─────────────────────────────────────────────────────────────

export type AppView = 'home' | 'pipeline' | 'settings' | 'history'

// ─── AI Status ────────────────────────────────────────────────────────────

export type AIStatus = 'checking' | 'connected' | 'disconnected' | 'reconnecting'

// ─── M2.5 Objective ───────────────────────────────────────────────────────

export type GoalMode = 'specific' | 'whole_data' | 'multi'

export interface ObjectiveResult {
  target_columns: string[]
  problem_type: string
  goal_mode: GoalMode
  explanation: string
}

// ─── M2-Ext Chat Bridge ───────────────────────────────────────────────────

export interface StepContext {
  step_id: string
  step_type: string
  step_name: string
  status: string
  technique: string | null
  user_decision: string | null
}

export interface ChatResult {
  intent: 'chat' | 'regenerate_step' | 'objective_change'
  message: string
  proposed_action: string | null
  step_id: string | null
  step_type: string | null
  technique: string | null
}

export interface ChatProposal {
  proposed_action: string
  step_id: string | null
  step_type: string | null
  technique: string | null
  intent: 'regenerate_step' | 'objective_change'
}

export interface RegenerateResult {
  step_id: string
  script: string
  provider_used: string
}

// ─── Step Techniques ──────────────────────────────────────────────────────

/**
 * Techniques available per step_type for the selector UI
 * Uses const assertion + satisfies for maximum type safety
 */
export const STEP_TECHNIQUES = {
  missing_values: ['median imputation', 'mean imputation', 'KNN imputer', 'drop rows', 'forward fill'],
  missing_numeric: ['median imputation', 'mean imputation', 'KNN imputer', 'drop rows'],
  missing_categorical: ['mode imputation', 'constant fill', 'drop rows'],
  encoding: ['one-hot encoding', 'label encoding', 'target encoding', 'ordinal encoding'],
  scaling: ['StandardScaler', 'MinMaxScaler', 'RobustScaler', 'Normalizer'],
  outlier_removal: ['IQR method', 'Z-score', 'Isolation Forest', 'LOF'],
  outlier: ['IQR method', 'Z-score', 'Isolation Forest', 'LOF'],
  feature_selection: ['SelectKBest', 'RFE', 'variance threshold', 'correlation filter'],
  class_balancing: ['SMOTE', 'RandomOverSampler', 'RandomUnderSampler', 'ADASYN'],
} as const satisfies Record<string, readonly string[]>

/** Step types that have technique selectors */
export type StepTypeWithTechniques = keyof typeof STEP_TECHNIQUES

/** All available technique names (union type) */
export type StepTechnique = ValueOf<typeof STEP_TECHNIQUES>[number]
