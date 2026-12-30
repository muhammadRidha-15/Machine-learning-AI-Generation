// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatMessage, PlannedStep } from '../../../types'
import { ChatPanel } from './ChatPanel'

const state = vi.hoisted(() => ({
  chatHistory: [] as ChatMessage[],
  isSendingChat: false,
  sendChat: vi.fn(),
  plannedSteps: [] as PlannedStep[],
}))
vi.mock('../../../stores/pipeline', () => ({ usePipelineStore: () => state }))
vi.mock('../../../shared/utils/tauri', () => ({ tauriInvoke: vi.fn().mockResolvedValue('model') }))

const assistant = (id: string, content: string): ChatMessage => ({ id, content, role: 'assistant', timestamp: new Date() })
const step = (id: string, overrides: Partial<PlannedStep> = {}): PlannedStep => ({
  id,
  step_type: 'preprocessing',
  step_name: `Step ${id}`,
  step_order: 1,
  reason: 'test',
  status: 'pending',
  ...overrides,
})

afterEach(() => { state.chatHistory = []; state.plannedSteps = []; state.sendChat.mockReset(); vi.clearAllMocks() })

describe('ChatPanel scroll synchronization', () => {
  it('follows updates at the bottom and counts new messages while scrolled up', async () => {
    const scroll = vi.fn()
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scroll })
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    state.chatHistory = [assistant('1', 'first')]
    const view = render(<ChatPanel />)
    await waitFor(() => expect(screen.getByText('9Router · model')).toBeInTheDocument())
    const container = screen.getByText('first').closest('[style*="overflow-y: auto"]')!
    Object.defineProperties(container, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 200 }, scrollTop: { configurable: true, writable: true, value: 800 } })
    scroll.mockClear()
    state.chatHistory = [assistant('1', 'first extended')]
    view.rerender(<ChatPanel />)
    expect(scroll).toHaveBeenCalledWith({ top: 1000, behavior: 'smooth' })
    expect(scroll.mock.contexts.every((target) => target === container)).toBe(true)
    expect(scrollIntoView).not.toHaveBeenCalled()

    container.scrollTop = 0
    fireEvent.scroll(container)
    scroll.mockClear()
    state.chatHistory = [assistant('1', 'first extended again'), assistant('2', 'new')]
    view.rerender(<ChatPanel />)
    expect(scroll).not.toHaveBeenCalled()
    expect(screen.getByTitle('Scroll ke bawah')).toHaveTextContent('1')
    fireEvent.click(screen.getByTitle('Scroll ke bawah'))
    expect(scroll).toHaveBeenLastCalledWith({ top: 1000, behavior: 'smooth' })
    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(screen.getByTitle('Scroll ke bawah')).toHaveStyle({ opacity: '0', pointerEvents: 'none' })
  })
})

describe('ChatPanel target step picker', () => {
  it('auto-selects the only eligible failed step and sends it as targetStepId', async () => {
    state.plannedSteps = [
      step('step-fail', { status: 'failed', step_name: 'Buang Kolom' }),
      step('step-load', { status: 'failed', step_type: 'load_data' }),
      step('step-template', { status: 'failed', render_mode: 'template' }),
      step('step-pending', { status: 'pending', step_name: 'Scaling' }),
    ]
    state.sendChat.mockResolvedValue(undefined)
    render(<ChatPanel />)
    await waitFor(() => expect(screen.getByText('9Router · model')).toBeInTheDocument())

    const select = screen.getByLabelText('Target step') as HTMLSelectElement
    expect(select.value).toBe('step-fail')
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['', 'step-fail', 'step-pending'])

    const textarea = screen.getByPlaceholderText('Tanyakan sesuatu...')
    fireEvent.change(textarea, { target: { value: 'Tolong perbaiki step ini' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })

    await waitFor(() => expect(state.sendChat).toHaveBeenCalledWith('Tolong perbaiki step ini', undefined, 'step-fail'))
  })

  it('does not auto-select when multiple failed steps qualify and honors explicit clear/select', async () => {
    state.plannedSteps = [
      step('step-a', { status: 'failed' }),
      step('step-b', { status: 'failed' }),
      step('step-p', { status: 'pending' }),
    ]
    state.sendChat.mockResolvedValue(undefined)
    render(<ChatPanel />)
    await waitFor(() => expect(screen.getByText('9Router · model')).toBeInTheDocument())

    const select = screen.getByLabelText('Target step') as HTMLSelectElement
    expect(select.value).toBe('')

    fireEvent.change(select, { target: { value: 'step-b' } })
    expect(select.value).toBe('step-b')
    const textarea = screen.getByPlaceholderText('Tanyakan sesuatu...')
    fireEvent.change(textarea, { target: { value: 'Perbaiki step b' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    await waitFor(() => expect(state.sendChat).toHaveBeenLastCalledWith('Perbaiki step b', undefined, 'step-b'))

    fireEvent.change(select, { target: { value: '' } })
    expect(select.value).toBe('')
    fireEvent.change(textarea, { target: { value: 'Pertanyaan umum' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })
    await waitFor(() => expect(state.sendChat).toHaveBeenLastCalledWith('Pertanyaan umum', undefined, undefined))
  })
})
