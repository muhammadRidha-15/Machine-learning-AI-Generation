export interface LabelTransform {
  transform_type: 'binary_threshold' | 'mapping' | 'none';
  column: string;
  threshold?: number | null;
  operator?: string | null;
  label_true?: string | null;
  label_false?: string | null;
}

export interface ObjectiveSpec {
  objective_text: string;
  problem_type: string;
  target_column: string;
  target_label_transform?: LabelTransform | null;
  algorithm?: string | null;
  training_mode?: 'single' | 'multi' | null;
  multi_model_candidates?: string[] | null;
  notes?: string | null;
}

export interface InterviewChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface InterviewResponse {
  reply: string;
  is_complete: boolean;
  spec?: ObjectiveSpec | null;
  suggested_quick_reply?: string | null;
}
