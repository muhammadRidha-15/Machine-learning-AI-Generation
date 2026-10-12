import { useState } from 'react'

interface ChatInputAreaProps {
  sending: boolean
  onSend: (message: string) => Promise<void>
}

export function ChatInputArea({ sending, onSend }: ChatInputAreaProps) {
  const [input, setInput] = useState('')

  async function handleSend() {
    if (!input.trim() || sending) return
    const msg = input
    setInput('')
    await onSend(msg)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div style={{
      padding: '12px 16px',
      borderTop: '1px solid var(--color-border)',
      backgroundColor: 'var(--color-surface)',
      flexShrink: 0,
    }}>
      <div style={{
        display: 'flex',
        gap: '8px',
        alignItems: 'flex-end',
        backgroundColor: 'var(--color-ground)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-md)',
        padding: '8px 8px 8px 12px',
      }}>
        <textarea
          rows={1}
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            e.target.style.height = 'auto'
            e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px'
          }}
          onKeyDown={handleKeyDown}
          placeholder="Tanyakan sesuatu..."
          style={{
            flex: 1,
            fontSize: '14px',
            backgroundColor: 'transparent',
            color: 'var(--color-text-primary)',
            fontFamily: 'inherit',
            resize: 'none',
            outline: 'none',
            border: 'none',
            lineHeight: '1.5',
            minHeight: '20px',
            maxHeight: '120px',
            overflowY: 'auto',
            padding: 0,
          }}
        />
        <button
          onClick={handleSend}
          disabled={!input.trim() || sending}
          style={{
            width: '32px',
            height: '32px',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            backgroundColor: input.trim() && !sending ? 'var(--color-primary)' : 'var(--color-border)',
            color: input.trim() && !sending ? 'white' : 'var(--color-text-tertiary)',
            cursor: input.trim() && !sending ? 'pointer' : 'not-allowed',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            transition: 'background-color 150ms ease-out',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M13 7L1 1l3 6-3 6 12-6z" fill="currentColor"/>
          </svg>
        </button>
      </div>
      <p style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', margin: '6px 0 0', textAlign: 'center' }}>
        Enter kirim · Shift+Enter baris baru
      </p>
    </div>
  )
}