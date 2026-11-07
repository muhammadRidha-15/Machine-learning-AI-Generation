// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ChatMessageItem } from './ChatMessageItem'
import type { ChatMessage } from '../../../../types'
import { useNotificationStore } from '../../../notifications'

const message = (role: ChatMessage['role'], content: string): ChatMessage => ({
  id: '1', role, content, timestamp: new Date(),
})

describe('ChatMessageItem', () => {
  beforeEach(() => {
    useNotificationStore.getState().clearAll()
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
})
