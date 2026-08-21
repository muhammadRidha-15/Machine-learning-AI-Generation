import { LuCheck, LuX } from 'react-icons/lu'
import type { ChatProposal } from '../../../../types'

interface ChatProposalCardProps {
  proposal: ChatProposal
  onApprove: () => void
  onDismiss: () => void
}

export function ChatProposalCard({ proposal, onApprove, onDismiss }: ChatProposalCardProps) {
  return (
    <div style={{
      alignSelf: 'flex-start',
      maxWidth: '92%',
      border: '1px solid var(--color-primary)',
      borderRadius: '12px',
      backgroundColor: 'var(--color-primary-subtle)',
      padding: '12px 14px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    }}>
      <span style={{ fontSize: '13px', color: 'var(--color-text-primary)', lineHeight: 1.5 }}>
        {proposal.proposed_action}
      </span>
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          onClick={onApprove}
          style={{
            padding: '6px 16px',
            borderRadius: '8px',
            border: 'none',
            backgroundColor: 'var(--color-primary)',
            color: 'white',
            fontSize: '13px',
            fontWeight: 500,
            cursor: 'pointer',
            fontFamily: 'inherit',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <LuCheck size={14} />
          Lanjutkan
        </button>
        <button
          onClick={onDismiss}
          style={{
            padding: '6px 16px',
            borderRadius: '8px',
            border: '1px solid var(--color-border)',
            backgroundColor: 'transparent',
            color: 'var(--color-text-secondary)',
            fontSize: '13px',
            cursor: 'pointer',
            fontFamily: 'inherit',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <LuX size={14} />
          Batal
        </button>
      </div>
    </div>
  )
}