// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '../../../types'
import { ChatPanel } from './ChatPanel'

const state = vi.hoisted(() => ({ chatHistory: [] as ChatMessage[], isSendingChat: false, sendChat: vi.fn() }))
vi.mock('../../../stores/pipeline', () => ({ usePipelineStore: () => state }))
vi.mock('../../../shared/utils/tauri', () => ({ tauriInvoke: vi.fn().mockResolvedValue('model') }))

const assistant = (id: string, content: string): ChatMessage => ({ id, content, role: 'assistant', timestamp: new Date() })

afterEach(() => { state.chatHistory = []; vi.restoreAllMocks() })

describe('ChatPanel scroll synchronization', () => {
  it('follows updates at the bottom and counts new messages while scrolled up', async () => {
    const scroll = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
    state.chatHistory = [assistant('1', 'first')]
    const view = render(<ChatPanel />)
    await waitFor(() => expect(screen.getByText('9Router · model')).toBeInTheDocument())
    scroll.mockClear()
    state.chatHistory = [assistant('1', 'first extended')]
    view.rerender(<ChatPanel />)
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth' })

    const container = screen.getByText('first extended').closest('.chat-md-body')!.parentElement!.parentElement!.parentElement!
    Object.defineProperties(container, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 200 }, scrollTop: { configurable: true, value: 0 } })
    fireEvent.scroll(container)
    scroll.mockClear()
    state.chatHistory = [assistant('1', 'first extended again'), assistant('2', 'new')]
    view.rerender(<ChatPanel />)
    expect(scroll).not.toHaveBeenCalled()
    expect(screen.getByTitle('Scroll ke bawah')).toHaveTextContent('1')
  })
})
