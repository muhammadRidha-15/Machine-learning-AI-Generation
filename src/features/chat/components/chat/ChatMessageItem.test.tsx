// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ChatMessageItem } from './ChatMessageItem'
import type { ChatMessage, PlannedStep } from '../../../../types'
import { useNotificationStore } from '../../../notifications'
import { usePipelineStore } from '../../../../stores/pipeline'

const mockTauriInvoke = vi.fn()
vi.mock('../../../../shared/utils/tauri', () => ({
  tauriInvoke: (...args: unknown[]) => mockTauriInvoke(...args),
}))

const message = (role: ChatMessage['role'], content: string): ChatMessage => ({
  id: '1', role, content, timestamp: new Date(),
})

const relatedMessage = (content: string, related_step_id: string | null = 'step-1'): ChatMessage => ({
  id: 'assistant-related',
  role: 'assistant',
  content,
  timestamp: new Date(),
  related_step_id,
})

const failedStep = (overrides: Partial<PlannedStep> = {}): PlannedStep => ({
  id: 'step-1',
  step_type: 'preprocessing',
  step_name: 'Preprocessing',
  step_order: 1,
  reason: 'Test',
  status: 'failed',
  generated_script: 'old script',
  ...overrides,
})

describe('ChatMessageItem', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockTauriInvoke.mockReset()
    useNotificationStore.getState().clearAll()
    usePipelineStore.setState({ plannedSteps: [], chatHistory: [], error: null })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
  })

  it('preserves user text and whitespace without parsing markdown', () => {
    render(<ChatMessageItem message={message('user', 'Hello\n**world**')} />)
    expect(screen.getByText('Hello **world**')).toHaveClass('whitespace-pre-wrap', '!bg-primary', 'text-white')
    expect(screen.queryByRole('strong')).not.toBeInTheDocument()
  })

  it('renders assistant markdown inside the typography container', () => {
    const content = '# One\n## Two\n### Three\n#### Four\n\n**bold** and `inline`\n\n- item\n\n1. first\n\n```python\nprint(1)\n```'
    const { container } = render(<ChatMessageItem message={message('assistant', content)} />)
    const body = container.querySelector('.chat-md-body')!
    for (let level = 1; level <= 4; level++) expect(body.querySelector(`h${level}`)).toBeInTheDocument()
    expect(body.querySelector('ul li')).toHaveTextContent('item')
    expect(body.querySelector('ol li')).toHaveTextContent('first')
    expect(body.querySelector('strong')).toHaveTextContent('bold')
    expect(body.querySelector('p code')).toHaveTextContent('inline')
    expect(body.querySelector('pre code')).toHaveTextContent('print(1)')
    expect(screen.getAllByRole('button', { name: /Salin blok kode/ })).toHaveLength(1)
    expect(body).not.toHaveClass('whitespace-pre-wrap')
  })

  it('renders raw scripts as text, never executable HTML', () => {
    const { container } = render(<ChatMessageItem message={message('assistant', '<script>window.chatXss = true</script>')} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('.chat-md-body')).toHaveTextContent('<script>window.chatXss = true</script>')
    expect((window as unknown as Record<string, unknown>).chatXss).toBeUndefined()
  })

  it('copies the original assistant message and aligns message actions by role', async () => {
    const original = '**Halo**\n\n```py\nprint("雪")\n```'
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const { container } = render(
      <>
        <ChatMessageItem message={message('user', 'teks user')} />
        <ChatMessageItem message={message('assistant', original)} />
      </>
    )

    const [userCopy, assistantCopy] = screen.getAllByRole('button', { name: 'Salin pesan' })
    expect(userCopy.parentElement).toHaveClass('items-end')
    expect(assistantCopy.parentElement).toHaveClass('items-start')
    fireEvent.click(assistantCopy)
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(original))
    expect(await screen.findByRole('button', { name: 'Salin pesan berhasil disalin' })).toBeInTheDocument()
    expect(container.querySelector('.chat-md-body')).toHaveTextContent('Halo')
  })

  it('shows success feedback only after clipboard writing resolves', async () => {
    let resolveWrite: (() => void) | undefined
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveWrite = resolve }))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<ChatMessageItem message={message('user', 'pending copy')} />)

    fireEvent.click(screen.getByRole('button', { name: 'Salin pesan' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('pending copy'))
    expect(screen.getByRole('button', { name: 'Salin pesan' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salin pesan berhasil disalin' })).not.toBeInTheDocument()

    resolveWrite?.()
    expect(await screen.findByRole('button', { name: 'Salin pesan berhasil disalin' })).toBeInTheDocument()
  })

  it('copies each fenced code block independently with exact whitespace and Unicode', async () => {
    const first = '\t  model = "雪"\n  fit()\n'
    const second = 'line one\n    line two\n'
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<ChatMessageItem message={message('assistant', `\`\`\`python\n${first}\`\`\`\n\n\`\`\`text\n${second}\`\`\``)} />)

    const codeButtons = screen.getAllByRole('button', { name: /Salin blok kode/ })
    expect(codeButtons).toHaveLength(2)
    fireEvent.click(codeButtons[0])
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(first))
    expect(await screen.findByRole('button', { name: 'Salin blok kode 1 berhasil disalin' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salin blok kode 2' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Salin blok kode 2' }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(second))
  })

  it('reports unavailable or rejected clipboard access without success feedback', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    render(<ChatMessageItem message={message('user', 'tidak dapat disalin')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Salin pesan' }))
    await waitFor(() => expect(useNotificationStore.getState().toasts).toHaveLength(1))
    expect(useNotificationStore.getState().toasts[0]).toMatchObject({ level: 'error', title: 'Gagal Menyalin' })
    expect(screen.getByRole('button', { name: 'Salin pesan' })).toBeInTheDocument()

    const writeText = vi.fn().mockRejectedValue(new Error('permission denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    fireEvent.click(screen.getByRole('button', { name: 'Salin pesan' }))
    await waitFor(() => expect(useNotificationStore.getState().toasts).toHaveLength(2))
    expect(useNotificationStore.getState().toasts[0]).toMatchObject({ level: 'error', title: 'Gagal Menyalin' })
    expect(screen.getByRole('button', { name: 'Salin pesan' })).toBeInTheDocument()
  })

  it('shows apply action on python blocks for eligible failed related step', () => {
    usePipelineStore.setState({ plannedSteps: [failedStep()] })
    const content = '```python\nprint("fix")\n```\n\n```text\nbukan python\n```'

    render(<ChatMessageItem message={relatedMessage(content)} />)

    expect(screen.getByRole('button', { name: 'Terapkan ke StepCard' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Salin blok kode/ })).toHaveLength(2)
  })

  it('hides apply action for user messages, missing relation, ineligible steps, and non-python blocks', () => {
    usePipelineStore.setState({ plannedSteps: [failedStep()] })
    const python = '```python\nprint("fix")\n```'

    const userView = render(
      <ChatMessageItem message={{ ...relatedMessage(python), role: 'user' }} />
    )
    expect(screen.queryByRole('button', { name: 'Terapkan ke StepCard' })).not.toBeInTheDocument()
    userView.unmount()

    const noRelationView = render(<ChatMessageItem message={message('assistant', python)} />)
    expect(screen.queryByRole('button', { name: 'Terapkan ke StepCard' })).not.toBeInTheDocument()
    noRelationView.unmount()

    const missingStepView = render(<ChatMessageItem message={relatedMessage(python, 'step-missing')} />)
    expect(screen.queryByRole('button', { name: 'Terapkan ke StepCard' })).not.toBeInTheDocument()
    missingStepView.unmount()

    const nonPythonView = render(<ChatMessageItem message={relatedMessage('```text\nprint("fix")\n```')} />)
    expect(screen.queryByRole('button', { name: 'Terapkan ke StepCard' })).not.toBeInTheDocument()
    nonPythonView.unmount()

    usePipelineStore.setState({ plannedSteps: [failedStep({ status: 'success' })] })
    const successStepView = render(<ChatMessageItem message={relatedMessage(python)} />)
    expect(screen.queryByRole('button', { name: 'Terapkan ke StepCard' })).not.toBeInTheDocument()
    successStepView.unmount()

    usePipelineStore.setState({ plannedSteps: [failedStep({ step_type: 'load_data' })] })
    const loadStepView = render(<ChatMessageItem message={relatedMessage(python)} />)
    expect(screen.queryByRole('button', { name: 'Terapkan ke StepCard' })).not.toBeInTheDocument()
    loadStepView.unmount()
  })

  it('applies python code to related StepCard and shows Diterapkan without running it', async () => {
    usePipelineStore.setState({ plannedSteps: [failedStep()] })
    mockTauriInvoke.mockResolvedValue(undefined)
    const script = 'print("fix")\n'

    render(<ChatMessageItem message={relatedMessage('```python\nprint("fix")\n```')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan ke StepCard' }))

    const applied = await screen.findByRole('button', { name: 'Diterapkan' })
    expect(applied).toBeDisabled()
    expect(mockTauriInvoke).toHaveBeenCalledTimes(1)
    expect(mockTauriInvoke).toHaveBeenCalledWith('cmd_apply_chat_code_to_step', {
      stepId: 'step-1',
      script,
    })
    expect(mockTauriInvoke.mock.calls.map(([command]) => command)).not.toContain('cmd_run_step')
    const updated = usePipelineStore.getState().plannedSteps[0]
    expect(updated.generated_script).toBe(script)
    expect(updated.status).toBe('pending')
  })

  it('shows inline AST rejection error without claiming applied on failure', async () => {
    usePipelineStore.setState({ plannedSteps: [failedStep()] })
    const reason = 'Validasi AST gagal: baris 2: import os tidak diizinkan'
    mockTauriInvoke.mockRejectedValue(new Error(reason))

    render(<ChatMessageItem message={relatedMessage('```python\nimport os\n```')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan ke StepCard' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(reason)
    expect(screen.getByRole('button', { name: 'Terapkan ke StepCard' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Diterapkan' })).not.toBeInTheDocument()
    expect(usePipelineStore.getState().plannedSteps[0]).toMatchObject({
      status: 'failed',
      generated_script: 'old script',
    })
  })

  it('prevents duplicate apply calls while request is pending', async () => {
    usePipelineStore.setState({ plannedSteps: [failedStep()] })
    let resolveInvoke: ((value: unknown) => void) | undefined
    mockTauriInvoke.mockImplementation(() => new Promise((resolve) => {
      resolveInvoke = resolve
    }))

    render(<ChatMessageItem message={relatedMessage('```python\nprint("fix")\n```')} />)
    const button = screen.getByRole('button', { name: 'Terapkan ke StepCard' })
    fireEvent.click(button)
    fireEvent.click(button)

    await waitFor(() => expect(mockTauriInvoke).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'Terapkan ke StepCard' })).toBeDisabled()

    resolveInvoke?.(undefined)
    expect(await screen.findByRole('button', { name: 'Diterapkan' })).toBeDisabled()
  })

  it('shows apply action for restored pending step and hides template steps', () => {
    const python = '```python\nprint("fix")\n```'
    usePipelineStore.setState({
      plannedSteps: [failedStep({ status: 'pending', render_mode: 'ai' })],
    })

    const pendingView = render(<ChatMessageItem message={relatedMessage(python)} />)
    expect(screen.getByRole('button', { name: 'Terapkan ke StepCard' })).toBeInTheDocument()
    pendingView.unmount()

    usePipelineStore.setState({
      plannedSteps: [failedStep({ status: 'failed', render_mode: 'template' })],
    })
    const templateView = render(<ChatMessageItem message={relatedMessage(python)} />)
    expect(screen.queryByRole('button', { name: 'Terapkan ke StepCard' })).not.toBeInTheDocument()
    templateView.unmount()
  })

  it('allows reapply after step fails again following successful apply', async () => {
    usePipelineStore.setState({ plannedSteps: [failedStep()] })
    mockTauriInvoke.mockResolvedValue(undefined)

    render(<ChatMessageItem message={relatedMessage('```python\nprint("fix")\n```')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan ke StepCard' }))
    expect(await screen.findByRole('button', { name: 'Diterapkan' })).toBeDisabled()

    act(() => {
      usePipelineStore.setState({
        plannedSteps: [failedStep({ status: 'failed', generated_script: 'print("fix")\n' })],
      })
    })

    expect(await screen.findByRole('button', { name: 'Terapkan ke StepCard' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Diterapkan' })).not.toBeInTheDocument()
  })

  it('ignores local state updates when unmounted while apply is pending', async () => {
    usePipelineStore.setState({ plannedSteps: [failedStep()] })
    let resolveInvoke: ((value: unknown) => void) | undefined
    mockTauriInvoke.mockImplementation(() => new Promise((resolve) => {
      resolveInvoke = resolve
    }))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const view = render(<ChatMessageItem message={relatedMessage('```python\nprint("fix")\n```')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan ke StepCard' }))
    await waitFor(() => expect(mockTauriInvoke).toHaveBeenCalledTimes(1))
    view.unmount()
    resolveInvoke?.(undefined)

    await waitFor(() => {
      expect(usePipelineStore.getState().plannedSteps[0].status).toBe('pending')
    })
    expect(consoleError).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
