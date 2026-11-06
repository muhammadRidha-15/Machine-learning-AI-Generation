import type { ChatMessage } from '../../../../types'
import { Card } from '../../../../shared/components/ui'
import { renderMarkdownToHtml } from '../../../../shared/utils/markdown'

interface ChatMessageItemProps {
  message: ChatMessage
}

export function ChatMessageItem({ message }: ChatMessageItemProps) {
  const isUser = message.role === 'user'

  return (
    <div className={`max-w-[88%] min-w-0 ${isUser ? 'self-end' : 'self-start'}`}>
      {!isUser && <div className="mb-1 pl-0.5 text-xs text-text-tertiary">AI Assistant</div>}
      {isUser ? (
        <Card className="!rounded-[12px_12px_2px_12px] !border-0 !bg-primary px-3.5 py-2 text-[13px] leading-[1.55] text-white whitespace-pre-wrap break-words">
          {message.content}
        </Card>
      ) : (
        <Card className="!rounded-[2px_12px_12px_12px] !bg-ground px-3.5 py-2.5 text-text-primary">
          <div className="chat-md-body" dangerouslySetInnerHTML={{ __html: renderMarkdownToHtml(message.content) }} />
        </Card>
      )}
    </div>
  )
}
