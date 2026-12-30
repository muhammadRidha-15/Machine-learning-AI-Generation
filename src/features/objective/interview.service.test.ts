import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelInterviewMessage, sendInterviewMessage } from './interview.service'

const mockInvoke = vi.hoisted(() => vi.fn())
vi.mock('../../shared/utils/tauri', () => ({ tauriInvoke: mockInvoke }))

describe('interview.service', () => {
  beforeEach(() => {
    mockInvoke.mockReset()
  })

  it('passes interviewId and sends only role/content history to the AI', async () => {
    mockInvoke.mockResolvedValue({ reply: 'Siap', is_complete: false })
    await sendInterviewMessage(
      'Halo',
      [{ role: 'user', content: 'Sebelumnya', cancelled: true }],
      'interview-1'
    )
    expect(mockInvoke).toHaveBeenCalledWith('cmd_interview_chat', {
      message: 'Halo',
      history: [{ role: 'user', content: 'Sebelumnya' }],
      interviewId: 'interview-1',
    })
  })

  it('cancels with interviewId and ignores the command result', async () => {
    mockInvoke.mockResolvedValue({ interview_id: 'interview-1', signalled: true })
    await expect(cancelInterviewMessage('interview-1')).resolves.toBeUndefined()
    expect(mockInvoke).toHaveBeenCalledWith('cmd_cancel_interview_chat', { interviewId: 'interview-1' })
  })
})
