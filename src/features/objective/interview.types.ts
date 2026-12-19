import type { LabelTransform, ObjectiveSpec } from '../../types'

export type { LabelTransform, ObjectiveSpec }

export interface InterviewChatMessage {
  role: 'user' | 'assistant';
  content: string;
  cancelled?: boolean;
}

export interface InterviewResponse {
  reply: string;
  is_complete: boolean;
  spec?: ObjectiveSpec | null;
  suggested_quick_reply?: string | null;
}
