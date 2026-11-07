import type { ChatMessage } from '../../../../types'
import { Card } from '../../../../shared/components/ui'
import { ChatCopyButton } from '../../../../shared/components/chat/ChatCopyButton'
import { CopyableMarkdown } from '../../../../shared/components/chat/CopyableMarkdown'

interface ChatMessageItemProps {
  message: ChatMessage
}

export function ChatMessageItem({ message }: ChatMessageItemProps) {
  const isUser = message.role === 'user'

  return (
    <div className={`max-w-[88%] min-w-0 ${isUser ? 'self-end' : 'self-start'}`}>
      {!isUser && <div className="mb-1 pl-0.5 text-xs text-text-tertiary">AI Assistant</div>}
      {isUser ? (
        <div className="flex flex-col items-end gap-0.5">
          <Card className="!rounded-[12px_12px_2px_12px] !border-0 !bg-primary px-3.5 py-2 text-[13px] leading-[1.55] text-white whitespace-pre-wrap break-words">
            {message.content}
          </Card>
          <ChatCopyButton text={message.content} label="Salin pesan" />
        </div>
      ) : (
        <div className="flex flex-col items-start gap-0.5">
          <Card className="!rounded-[2px_12px_12px_12px] !bg-ground px-3.5 py-2.5 text-text-primary">
            <CopyableMarkdown content={message.content} />
          </Card>
          <ChatCopyButton text={message.content} label="Salin pesan" />
        </div>
      )}
    </div>
  )
}
