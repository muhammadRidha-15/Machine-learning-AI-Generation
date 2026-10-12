import type { ChatMessage } from '../../../../types'
import { renderMarkdown } from '../../../../shared/utils/markdown'

interface ChatMessageItemProps {
  message: ChatMessage
}

export function ChatMessageItem({ message }: ChatMessageItemProps) {
  const isUser = message.role === 'user'

  return (
    <div
      key={message.id}
      style={{
        alignSelf: isUser ? 'flex-end' : 'flex-start',
        maxWidth: '88%',
      }}
    >
      {!isUser && (
        <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', marginBottom: '4px', paddingLeft: '2px' }}>
          AI Assistant
        </div>
      )}
      <div style={{
        padding: '8px 12px',
        borderRadius: isUser ? '12px 12px 2px 12px' : '2px 12px 12px 12px',
        backgroundColor: isUser ? 'var(--color-primary)' : 'var(--color-ground)',
        color: isUser ? 'white' : 'var(--color-text-primary)',
        border: isUser ? 'none' : '1px solid var(--color-border)',
        fontSize: '14px',
        lineHeight: '1.55',
        whiteSpace: 'pre-wrap',
      }}>
        {renderMarkdown(message.content)}
      </div>
    </div>
  )
}