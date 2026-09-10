import { tauriInvoke } from '../../shared/utils/tauri';
import { InterviewChatMessage, InterviewResponse, ObjectiveSpec } from './interview.types';

export async function sendInterviewMessage(
  message: string,
  history: InterviewChatMessage[]
): Promise<InterviewResponse> {
  return tauriInvoke<InterviewResponse>('cmd_interview_chat', {
    message,
    history,
  });
}

export async function finalizeObjectiveSpec(spec: ObjectiveSpec): Promise<void> {
  return tauriInvoke<void>('cmd_finalize_objective', { spec });
}
