export function ChatTypingIndicator() {
  return (
    <div style={{ alignSelf: 'flex-start', maxWidth: '88%' }}>
      <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', marginBottom: '4px', paddingLeft: '2px' }}>
        AI Assistant
      </div>
      <div style={{
        padding: '8px 12px',
        borderRadius: '2px 12px 12px 12px',
        backgroundColor: 'var(--color-ground)',
        border: '1px solid var(--color-border)',
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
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