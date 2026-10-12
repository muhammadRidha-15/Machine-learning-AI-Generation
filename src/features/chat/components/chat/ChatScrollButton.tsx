interface ChatScrollButtonProps {
  show: boolean
  unreadCount: number
  onClick: () => void
}

export function ChatScrollButton({ show, unreadCount, onClick }: ChatScrollButtonProps) {
  return (
    <div style={{ position: 'relative', flexShrink: 0, height: 0 }}>
      <button
        onClick={onClick}
        title="Scroll ke bawah"
        style={{
          position: 'absolute',
          bottom: '12px',
          right: '16px',
          width: '32px',
          height: '32px',
          borderRadius: '50%',
          border: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-surface)',
          color: 'var(--color-text-primary)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
          zIndex: 20,
          opacity: show ? 1 : 0,
          pointerEvents: show ? 'auto' : 'none',
          transition: 'opacity 200ms ease',
        }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M6 9L1 4h10L6 9z" fill="currentColor"/>
        </svg>
        {unreadCount > 0 && (
          <div style={{
            position: 'absolute',
            top: '-6px',
            right: '-6px',
            minWidth: '16px',
            height: '16px',
            borderRadius: 'var(--radius-full)',
            backgroundColor: 'var(--color-primary)',
            color: 'white',
            fontSize: '10px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 4px',
            lineHeight: 1,
          }}>
            {unreadCount > 9 ? '9+' : unreadCount}
          </div>
        )}
      </button>
    </div>
  )
}