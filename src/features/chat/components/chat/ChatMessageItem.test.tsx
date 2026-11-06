// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ChatMessageItem } from './ChatMessageItem'
import type { ChatMessage } from '../../../../types'

const message = (role: ChatMessage['role'], content: string): ChatMessage => ({
  id: '1', role, content, timestamp: new Date(),
})

describe('ChatMessageItem', () => {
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
    expect(body).not.toHaveClass('whitespace-pre-wrap')
  })

  it('renders raw scripts as text, never executable HTML', () => {
    const { container } = render(<ChatMessageItem message={message('assistant', '<script>window.chatXss = true</script>')} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('.chat-md-body')).toHaveTextContent('<script>window.chatXss = true</script>')
    expect((window as unknown as Record<string, unknown>).chatXss).toBeUndefined()
  })
})
