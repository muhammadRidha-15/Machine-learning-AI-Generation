import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ChatMessage, ChatResult } from '../../types'
import { ChatMessageItem } from '../../features/chat/components/chat/ChatMessageItem'

const mockTauriInvoke = vi.fn()
vi.mock('../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

import { usePipelineStore } from './index'
import { createChatSlice } from './chatSlice'

describe('ChatSlice Store (TASK-144)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePipelineStore.setState({
      chatHistory: [],
      plannedSteps: [],
      targetColumns: ['target'],
      goalMode: 'specific',
      error: null,
      isSendingChat: false,
    })
  })

  it('sends chat message and appends assistant message using result.message without proposal state', async () => {
    const mockResult: ChatResult = {
      message: 'Here is an analysis of your pipeline data.',
    }
    mockTauriInvoke.mockResolvedValue(mockResult)

    await usePipelineStore.getState().sendChat('Can you analyze my dataset?')

    expect(mockTauriInvoke).toHaveBeenCalledTimes(1)
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_send_chat', expect.objectContaining({
      message: 'Can you analyze my dataset?',
      targetColumns: ['target'],
      goalMode: 'specific',
    }))

    const state = usePipelineStore.getState()
    expect(state.chatHistory).toHaveLength(2)
    expect(state.chatHistory[0].role).toBe('user')
    expect(state.chatHistory[0].content).toBe('Can you analyze my dataset?')
    expect(state.chatHistory[1].role).toBe('assistant')
    expect(state.chatHistory[1].content).toBe('Here is an analysis of your pipeline data.')

    // Store must not have proposal state or obsolete proposal actions
    expect((state as any).pendingProposal).toBeUndefined()
    expect((state as any).setPendingProposal).toBeUndefined()
    expect((state as any).applyProposalScript).toBeUndefined()
  })

  it('uses transferred interview history as context for the next chat', async () => {
    const history: ChatMessage[] = [
      { id: '1', role: 'user', content: 'Tujuan saya', timestamp: new Date() },
      { id: '2', role: 'assistant', content: 'Saran interview', timestamp: new Date() },
    ]
    usePipelineStore.getState().setChatHistory(history)
    mockTauriInvoke.mockResolvedValue({ message: 'Jawaban lanjutan' })
    await usePipelineStore.getState().sendChat('Pertanyaan lanjutan')
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_send_chat', expect.objectContaining({
      recentHistory: [
        { role: 'user', content: 'Tujuan saya' },
        { role: 'assistant', content: 'Saran interview' },
      ],
    }))
    expect(usePipelineStore.getState().chatHistory.map((message) => message.content)).toEqual([
      'Tujuan saya', 'Saran interview', 'Pertanyaan lanjutan', 'Jawaban lanjutan',
    ])
  })

  it('surfaces Tauri error strings directly in error state', async () => {
    mockTauriInvoke.mockRejectedValue('Tauri error: AI provider rate limit reached')

    await usePipelineStore.getState().sendChat('Hello AI')

    const state = usePipelineStore.getState()
    expect(state.error).toBe('Tauri error: AI provider rate limit reached')
    expect(state.isSendingChat).toBe(false)
  })

  it('does not have proposal actions or pendingProposal on createChatSlice', () => {
    const chatSlice = createChatSlice(
      vi.fn(),
      () => ({} as any),
      {} as any
    )
    expect((chatSlice as any).pendingProposal).toBeUndefined()
    expect((chatSlice as any).setPendingProposal).toBeUndefined()
    expect((chatSlice as any).applyProposalScript).toBeUndefined()
  })

  it('renders legacy chat history content as plain text without JSON parsing', () => {
    const legacyRawJsonContent = '{"intent": "chat", "message": "Legacy raw json payload"}'
    const legacyMessage: ChatMessage = {
      id: 'legacy-msg-1',
      role: 'assistant',
      content: legacyRawJsonContent,
      timestamp: new Date(),
    }

    render(<ChatMessageItem message={legacyMessage} />)

    // Should display the raw text directly without attempting JSON.parse
    expect(screen.getByText(legacyRawJsonContent)).toBeDefined()
  })
})
