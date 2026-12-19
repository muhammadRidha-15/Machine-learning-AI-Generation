import { tauriInvoke } from '../../shared/utils/tauri';
import { InterviewChatMessage, InterviewResponse, ObjectiveSpec } from './interview.types';

export async function sendInterviewMessage(
  message: string,
  history: InterviewChatMessage[],
  interviewId: string
): Promise<InterviewResponse> {
  return tauriInvoke<InterviewResponse>('cmd_interview_chat', {
    message,
    history: history.map(({ role, content }) => ({ role, content })),
    interviewId,
  });
}

export async function cancelInterviewMessage(interviewId: string): Promise<void> {
  await tauriInvoke<{ interview_id: string; signalled: boolean }>('cmd_cancel_interview_chat', {
    interviewId,
  });
}

export async function finalizeObjectiveSpec(spec: ObjectiveSpec): Promise<void> {
  return tauriInvoke<void>('cmd_finalize_objective', { spec });
}
