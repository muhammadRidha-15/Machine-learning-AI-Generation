import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { ChatMessage, ChatResult, PlannedStep } from '../../types'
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

  it('stores related_step_id from chat result on appended assistant message', async () => {
    mockTauriInvoke.mockResolvedValue({
      message: 'Perbaikan saran',
      related_step_id: 'step-7',
    } satisfies ChatResult)

    await usePipelineStore.getState().sendChat('Kenapa gagal?', 'step-7')

    const assistant = usePipelineStore.getState().chatHistory[1]
    expect(assistant.role).toBe('assistant')
    expect(assistant.related_step_id).toBe('step-7')
  })

  it('forwards manual targetStepId without automatic repair isolation', async () => {
    usePipelineStore.setState({
      plannedSteps: [{
        id: 'step-9',
        step_type: 'preprocessing',
        step_name: 'Buang Kolom',
        step_order: 1,
        reason: 'test',
        status: 'failed',
        generated_script: 'df = df.drop(columns=["x"])',
      }],
    })
    mockTauriInvoke.mockResolvedValue({
      message: 'Perbaikan saran',
      related_step_id: 'step-9',
    } satisfies ChatResult)

    await usePipelineStore.getState().sendChat('Tolong perbaiki step ini', undefined, 'step-9')

    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_send_chat', expect.objectContaining({
      automaticStepId: undefined,
      targetStepId: 'step-9',
      stepsContext: [expect.objectContaining({
        step_id: 'step-9',
        generated_script: 'df = df.drop(columns=["x"])',
      })],
      recentHistory: [],
    }))
    expect(usePipelineStore.getState().chatHistory[1].related_step_id).toBe('step-9')
  })

  it('stores null related_step_id when chat result omits it', async () => {
    mockTauriInvoke.mockResolvedValue({ message: 'Tanpa step terkait' } satisfies ChatResult)

    await usePipelineStore.getState().sendChat('Halo')

    expect(usePipelineStore.getState().chatHistory[1].related_step_id).toBeNull()
  })

  it('applies chat code to step on success, updates plannedSteps, and marks persisted mutation', async () => {
    const step: PlannedStep = {
      id: 'step-1',
      step_type: 'preprocessing',
      step_name: 'Preprocessing',
      step_order: 1,
      reason: 'Test',
      status: 'failed',
      generated_script: 'old script',
      execution_result: {
        success: false,
        stdout: '',
        stderr: 'error',
        output_csv_path: null,
        new_profile: null,
        execution_time_ms: 10,
        generated_script: 'old script',
        provider_used: 'deepseek',
      },
      user_decision: 'approved',
      parameters: [],
    }
    const recordPersistedMutation = vi.fn()
    usePipelineStore.setState({
      plannedSteps: [step],
      recordPersistedMutation,
    })
    mockTauriInvoke.mockResolvedValue(undefined)

    const result = await usePipelineStore.getState().applyChatCodeToStep('step-1', 'print("fixed")')

    expect(result).toEqual({ success: true })
    expect(mockTauriInvoke).toHaveBeenCalledTimes(1)
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_apply_chat_code_to_step', {
      stepId: 'step-1',
      script: 'print("fixed")',
    })
    const updated = usePipelineStore.getState().plannedSteps[0]
    expect(updated).toMatchObject({
      id: 'step-1',
      step_type: 'preprocessing',
      generated_script: 'print("fixed")',
      status: 'pending',
      parameters: [],
    })
    expect(updated.execution_result).toBeUndefined()
    expect(updated.user_decision).toBeUndefined()
    expect(recordPersistedMutation).toHaveBeenCalledTimes(1)
  })

  it('returns normalized apply error without mutating plannedSteps', async () => {
    const step: PlannedStep = {
      id: 'step-1',
      step_type: 'preprocessing',
      step_name: 'Preprocessing',
      step_order: 1,
      reason: 'Test',
      status: 'failed',
      generated_script: 'old script',
    }
    const plannedSteps = [step]
    const recordPersistedMutation = vi.fn()
    usePipelineStore.setState({ plannedSteps, recordPersistedMutation })

    mockTauriInvoke.mockRejectedValueOnce(new Error('Validasi AST gagal: baris 2: import os dilarang'))
    const fromError = await usePipelineStore.getState().applyChatCodeToStep('step-1', 'import os')
    expect(fromError).toEqual({ success: false, error: 'Validasi AST gagal: baris 2: import os dilarang' })

    mockTauriInvoke.mockRejectedValueOnce('Validasi AST gagal: baris 1: open dilarang')
    const fromString = await usePipelineStore.getState().applyChatCodeToStep('step-1', 'open("x")')
    expect(fromString).toEqual({ success: false, error: 'Validasi AST gagal: baris 1: open dilarang' })

    expect(usePipelineStore.getState().plannedSteps).toEqual([step])
    expect(usePipelineStore.getState().plannedSteps[0].generated_script).toBe('old script')
    expect(usePipelineStore.getState().plannedSteps[0].status).toBe('failed')
    expect(recordPersistedMutation).not.toHaveBeenCalled()
  })

  it('discards apply result when project generation or session changes while pending', async () => {
    const step: PlannedStep = {
      id: 'step-1',
      step_type: 'preprocessing',
      step_name: 'Preprocessing',
      step_order: 1,
      reason: 'Test',
      status: 'failed',
      generated_script: 'old script',
    }
    const session = (id: string) => ({
      id,
      dataset_name: 'data.csv',
      problem_type: null,
      algorithm: null,
      algorithm_mode: 'auto' as const,
      status: 'active' as const,
      final_accuracy: null,
    })
    const recordPersistedMutation = vi.fn()
    usePipelineStore.setState({
      plannedSteps: [step],
      recordPersistedMutation,
      projectGeneration: 3,
      currentSession: session('ses-1'),
    })

    let resolveInvoke: ((value: unknown) => void) | undefined
    mockTauriInvoke.mockImplementationOnce(() => new Promise((resolve) => {
      resolveInvoke = resolve
    }))
    const generationPending = usePipelineStore.getState().applyChatCodeToStep('step-1', 'print(1)')
    usePipelineStore.setState({ projectGeneration: 4 })
    resolveInvoke?.(undefined)

    expect(await generationPending).toEqual({
      success: false,
      error: 'Sesi atau proyek berubah sebelum kode diterapkan.',
    })
    expect(usePipelineStore.getState().plannedSteps).toEqual([step])
    expect(recordPersistedMutation).not.toHaveBeenCalled()

    usePipelineStore.setState({
      plannedSteps: [step],
      recordPersistedMutation,
      projectGeneration: 4,
      currentSession: session('ses-1'),
    })
    let resolveSecondInvoke: ((value: unknown) => void) | undefined
    mockTauriInvoke.mockImplementationOnce(() => new Promise((resolve) => {
      resolveSecondInvoke = resolve
    }))
    const sessionPending = usePipelineStore.getState().applyChatCodeToStep('step-1', 'print(2)')
    usePipelineStore.setState({ currentSession: session('ses-2') })
    resolveSecondInvoke?.(undefined)

    expect(await sessionPending).toEqual({
      success: false,
      error: 'Sesi atau proyek berubah sebelum kode diterapkan.',
    })
    expect(usePipelineStore.getState().plannedSteps).toEqual([step])
    expect(recordPersistedMutation).not.toHaveBeenCalled()
  })
})
