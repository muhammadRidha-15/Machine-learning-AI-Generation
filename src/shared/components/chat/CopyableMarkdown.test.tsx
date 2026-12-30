// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CopyableMarkdown } from './CopyableMarkdown'

describe('CopyableMarkdown', () => {
  it('passes code, language, and 1-based block numbers to renderCodeActions while keeping copy buttons', () => {
    const renderCodeActions = vi.fn((_code: string, language: string | null, blockNumber: number) => (
      <button type="button">Aksi {blockNumber} {language ?? 'none'}</button>
    ))
    const content = '```python\nprint(1)\n```\n\n```py\n  x = "雪"\n```\n\n```\ny = 3\n```'

    render(<CopyableMarkdown content={content} renderCodeActions={renderCodeActions} />)

    expect(renderCodeActions.mock.calls).toEqual([
      ['print(1)\n', 'python', 1],
      ['  x = "雪"\n', 'py', 2],
      ['y = 3\n', null, 3],
    ])
    expect(screen.getAllByRole('button', { name: /Salin blok kode/ })).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Aksi 1 python' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aksi 2 py' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Aksi 3 none' })).toBeInTheDocument()
  })

  it('updates rendered actions when renderCodeActions changes for the same content', () => {
    const content = '```python\nprint(1)\n```'
    const { rerender } = render(
      <CopyableMarkdown content={content} renderCodeActions={() => <span>Lama</span>} />
    )
    expect(screen.getByText('Lama')).toBeInTheDocument()

    rerender(
      <CopyableMarkdown content={content} renderCodeActions={() => <span>Baru</span>} />
    )
    expect(screen.getByText('Baru')).toBeInTheDocument()
    expect(screen.queryByText('Lama')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Salin blok kode 1/ })).toBeInTheDocument()
  })

  it('renders only copy actions when renderCodeActions is omitted', () => {
    render(<CopyableMarkdown content={'```python\nprint(1)\n```'} />)

    expect(screen.getByRole('button', { name: /Salin blok kode 1/ })).toBeInTheDocument()
  })
})
