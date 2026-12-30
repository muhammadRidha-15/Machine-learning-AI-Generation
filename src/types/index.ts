export interface LabelTransform {
  transform_type: 'binary_threshold' | 'mapping' | 'keyword_rules' | 'lexicon_sentiment' | 'none'
  column: string
  threshold?: number | null
  operator?: string | null
  label_true?: string | null
  label_false?: string | null
  classes?: string[] | null
  rule_summary?: string | null
}

export interface ObjectiveSpec {
  objective_text: string
  problem_type: string
  target_column: string
  target_label_transform?: LabelTransform | null
  algorithm?: string | null
  training_mode?: 'single' | 'multi' | null
  multi_model_candidates?: string[] | null
  notes?: string | null
}

// ─── Utility Types ────────────────────────────────────────────────────────

import type { ValueOf } from './utils'
export type { ValueOf, ReadonlyDeep, NonEmptyArray, ConstValues } from './utils'
export * from './algorithms'

// ─── Dataset & Profiling ───────────────────────────────────────────────────

export interface DatasetProfile {
  shape: [number, number]           // [rows, cols]
  columns: string[]
  dtypes: Record<string, string>
  missing_values: Record<string, number>
  missing_ratio: Record<string, number>
  numeric_cols: string[]
  categorical_cols: string[]
  text_cols: string[]
  unique_counts: Record<string, number>
  sample: Record<string, unknown>[]
  problem_type: 'classification' | null
  target_candidates: string[]
}

// ─── Pipeline ─────────────────────────────────────────────────────────────

export type StepPhase = 'pre_split' | 'post_split_feature' | 'post_training'

export type StepCatalogOrigin = 'builtin' | 'custom' | 'candidate' | 'promoted_snapshot'

export interface StepCatalogEntry {
  step_type: StepType
  display_name: string
  phase: StepPhase
  description: string
  default_technique?: string | null
  origin: StepCatalogOrigin
  status: string
  usage_count: number
}

export type BuiltInStepType =
  | 'load_data'
  | 'drop_columns'
  | 'drop_irrelevant'
  | 'split_data'
  | 'imputation'
  | 'missing_values'
  | 'missing_numeric'
  | 'missing_categorical'
  | 'drop_high_missing'
  | 'encoding'
  | 'categorical_encoding'
  | 'scaling'
  | 'scaling_normalization'
  | 'outlier'
  | 'outlier_removal'
  | 'feature_engineering'
  | 'feature_selection'
  | 'dimensionality_reduction'
  | 'class_balancing'
  | 'train_test_data'
  | 'data_splitting_leakage'
  | 'datetime_text'
  | 'train_test_split'
  | 'training'
  | 'model_comparison'
  | 'evaluation'
  | 'plot_confusion_matrix'
  | 'plot_roc_curve'
  | 'plot_pr_curve'
  | 'plot_feature_importance'
  | 'custom'

export type StepType = BuiltInStepType | (string & {})

export type StepStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped'

export type UserDecision = 'approved' | 'skipped' | 'rejected'

export interface ModelComparisonItem {
  algorithm: string
  cv_metric: string
  cv_mean: number
  cv_std: number
  fit_time_ms: number
  status: 'success' | 'failed'
  error_message?: string | null
}

export interface JupyterDisplayOutput {
  mime_type: string
  data: string
  is_base64: boolean
}

export interface JupyterExecutionOutput {
  preview: string | null
  displays: JupyterDisplayOutput[]
  error: {
    error_code: string
    exception_name: string
    exception_message: string
    traceback: string
  } | null
  diagnostics: {
    execution_count: number | null
    states: string[]
    discarded_display_count: number
    truncated: boolean
  }
}

export interface StepResult {
  success: boolean
  stdout: string
  stderr: string
  output_csv_path: string | null
  new_profile: DatasetProfile | null
  execution_time_ms: number
  generated_script: string
  provider_used: string
  allow_automatic_repair?: boolean
  downstream_invalidated?: boolean
  explanation?: string
  parameters?: StepParameter[]
  metrics?: Record<string, any>
  plots?: Record<string, string>
  execution_output?: JupyterExecutionOutput | null
  rollback?: Record<string, boolean> | null
  kernel_action?: string | null
  error_code?: string | null
  recovery_action?: 'retry' | 'reset_session' | null
  model_id?: string
  model_comparison?: ModelComparisonItem[]
  runtime_summary?: unknown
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

export interface StepParameter {
  key: string
  label: string
  description: string
  param_type: 'number' | 'string' | 'boolean' | 'select' | 'list'
  value: string | number | boolean | (string | number | boolean)[]
  default: string | number | boolean | (string | number | boolean)[]
  source?: 'ai' | 'user' | 'script' | 'template'
  ignored?: boolean
  options?: string[]
  min?: number
  max?: number
  step?: number
  unit?: string
}

export interface PlannedStep {
  id: string
  step_type: string
  step_name: string
  step_order: number
  reason: string
  recommended_technique?: string | null
  technique_reason?: string | null
  status: StepStatus
  generated_script?: string
  render_mode?: string | null
  execution_result?: StepResult
  user_decision?: UserDecision
  parameters?: StepParameter[]
  columns_affected?: string[]
}

export interface CustomStepAnalysisResult {
  has_recommendation: boolean
  detected_technique: string
  explanation: string
  original_code: string
  recommended_code: string
  improvements: string[]
}

// ─── Plan Mode & Algorithm Selection ──────────────────────────────────────

export type PlanMode = 'not_selected' | 'auto' | 'manual'

export interface RecommendedAlgorithm {
  algorithm: string
  confidence: 'Tinggi' | 'Sedang' | 'Rendah'
  explanation: string
}

export interface DatasetAlgorithmCandidate {
  name: string
  confidence: number
  explanation: string
  is_recommended: boolean
}

// ─── Session ──────────────────────────────────────────────────────────────

export interface Session {
  id: string
  dataset_name: string
  problem_type: 'classification' | null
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
  related_step_id?: string | null
  provider_used?: string
}

// ─── AI Provider ──────────────────────────────────────────────────────────

export type AIProvider = '9router' | 'deepseek' | 'openai'

export interface MemoryStats {
  procedural_count: number
  user_created_steps_count: number
  library_validated_count: number
  episodic_count: number
  failure_count: number
  pending_patches_count: number
  chat_context_count: number
}

export interface LibraryStep {
  id: number
  step_type: string
  step_name?: string | null
  trigger_condition: string
  python_script: string
  success_count: number
  avg_improvement?: number | null
  is_user_created: boolean
  is_library_validated: boolean
  validation_reasoning?: string | null
}

export interface PromptPatch {
  id: number
  created_at: string
  target_file: string
  patch_type: string
  reasoning: string
  original_snippet?: string | null
  proposed_snippet: string
  status: string
  reviewed_at?: string | null
}

export interface ChatContextSnippet {
  id: number
  context_type: string
  context_key: string
  context_value: string
  relevance_score: number
  updated_at: string
}

export interface EpisodicMemoryRecord {
  id: number
  created_at: string
  session_id?: string | null
  dataset_name: string
  dataset_hash?: string | null
  problem_type: string
  algorithm?: string | null
  steps_taken: string
  final_accuracy?: number | null
  final_score_metric?: string | null
  user_feedback?: string | null
}

// ─── UI State ─────────────────────────────────────────────────────────────

export type AppView = 'home' | 'pipeline' | 'settings' | 'history'

// ─── AI Status ────────────────────────────────────────────────────────────

export type AIStatus = 'checking' | 'connected' | 'disconnected' | 'reconnecting'

export interface TokenUsage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  estimated_cost_usd: number
}

// ─── M2.5 Objective ───────────────────────────────────────────────────────

export type GoalMode = 'specific' | 'multi'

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
  generated_script?: string | null
}

export interface ChatResult {
  message: string
  related_step_id?: string | null
}

export interface RegenerateResult {
  step_id: string
  script: string
  provider_used: string
  parameters?: StepParameter[]
}

// ─── Step Techniques ──────────────────────────────────────────────────────

/**
 * Techniques available per step_type for the selector UI
 * Uses const assertion + satisfies for maximum type safety
 */
export const STEP_TECHNIQUES = {
  drop_columns: ['drop ID columns', 'drop constant columns', 'drop duplicate columns', 'drop leakage columns'],
  drop_irrelevant: ['drop ID columns', 'drop constant columns', 'drop duplicate columns', 'drop leakage columns'],
  imputation: ['median imputation', 'mean imputation', 'mode imputation', 'KNN imputer', 'drop rows', 'forward fill'],
  missing_values: ['median imputation', 'mean imputation', 'KNN imputer', 'drop rows', 'forward fill'],
  missing_numeric: ['median imputation', 'mean imputation', 'KNN imputer', 'drop rows'],
  missing_categorical: ['mode imputation', 'constant fill', 'drop rows'],
  drop_high_missing: ['drop columns', 'drop rows', 'missing indicator'],
  encoding: ['one-hot encoding', 'label encoding', 'target encoding', 'ordinal encoding'],
  categorical_encoding: ['one-hot encoding', 'ordinal encoding', 'frequency encoding', 'rare category grouping'],
  scaling: ['StandardScaler', 'MinMaxScaler', 'RobustScaler', 'Normalizer'],
  scaling_normalization: ['StandardScaler', 'MinMaxScaler', 'RobustScaler', 'Normalizer'],
  outlier_removal: ['IQR method', 'Z-score'],
  outlier: ['IQR method', 'Z-score'],
  feature_engineering: ['datetime features', 'ratio features', 'binning', 'log transform', 'interaction features'],
  feature_selection: ['SelectKBest', 'RFE', 'variance threshold', 'correlation filter'],
  dimensionality_reduction: ['PCA', 'TruncatedSVD', 'IncrementalPCA'],
  class_balancing: ['class_weight balanced', 'SMOTE', 'RandomOverSampler', 'RandomUnderSampler', 'ADASYN'],
  data_splitting_leakage: ['train/test split', 'stratified split', 'chronological split', 'fit train only'],
  datetime_text: ['datetime parts', 'elapsed time', 'TF-IDF', 'text length features', 'drop raw IDs'],
  plot_confusion_matrix: ['confusion matrix heatmap'],
  plot_roc_curve: ['ROC AUC curve plot'],
  plot_pr_curve: ['precision recall curve plot'],
  plot_feature_importance: ['feature importance bar chart'],
} as const satisfies Partial<Record<BuiltInStepType, readonly string[]>>

/** Step types that have technique selectors */
export type StepTypeWithTechniques = keyof typeof STEP_TECHNIQUES

/** All available technique names (union type) */
export type StepTechnique = ValueOf<typeof STEP_TECHNIQUES>[number]

// ─── Plot Step Catalog ─────────────────────────────────────────────────────

/** All plot step types as a readonly set — single source of truth for UI guards */
export const PLOT_STEP_TYPES = new Set<StepType>([
  'plot_confusion_matrix',
  'plot_roc_curve',
  'plot_pr_curve',
  'plot_feature_importance',
] as const)

export type PlotStepType = Extract<
  BuiltInStepType,
  | 'plot_confusion_matrix'
  | 'plot_roc_curve'
  | 'plot_pr_curve'
  | 'plot_feature_importance'
>

/** Narrowing helper: check if a step_type is a visualisation plot step */
export function isPlotStepType(stepType: string): stepType is PlotStepType {
  return PLOT_STEP_TYPES.has(stepType as StepType)
}

// ─── Package Management ────────────────────────────────────────────────────

export interface PackageItem {
  name: string
  version: string
  is_required: boolean
  is_optional: boolean
  status: 'installed' | 'missing' | string
  /** Top-level Python import name from the curated catalog (absent for custom packages). */
  import_name?: string
  /** Pipeline steps this library is relevant to (absent/empty when always applicable). */
  steps?: string[]
}

export interface PackageListResponse {
  packages: PackageItem[]
  python_version: string
  environment_path: string
}

export interface PackageActionResponse {
  success: boolean
  package_name: string
  message: string
}

