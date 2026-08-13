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
  | 'missing_numeric'
  | 'missing_categorical'
  | 'drop_high_missing'
  | 'encoding'
  | 'scaling'
  | 'outlier'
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
