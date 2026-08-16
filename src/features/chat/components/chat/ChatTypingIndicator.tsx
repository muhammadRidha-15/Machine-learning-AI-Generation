export function ChatTypingIndicator() {
  return (
    <div style={{ alignSelf: 'flex-start', maxWidth: '88%' }}>
      <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginBottom: '3px', paddingLeft: '2px' }}>
        AI Assistant
      </div>
      <div style={{
        padding: '9px 13px',
        borderRadius: '2px 12px 12px 12px',
        backgroundColor: 'var(--color-ground)',
        border: '1px solid var(--color-border)',
        display: 'flex',
        alignItems: 'center',
        gap: '5px',
      }}>
        {[0, 1, 2].map(i => (
          <div key={i} style={{
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            backgroundColor: 'var(--color-primary)',
            opacity: 0.4,
            animation: `bounce 1.2s ${i * 0.2}s infinite ease-in-out`,
          }} />
        ))}
      </div>
    </div>
  )
}