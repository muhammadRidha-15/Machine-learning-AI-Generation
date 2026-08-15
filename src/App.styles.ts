/**
 * App.tsx Style Objects
 * Extracted inline styles for better maintainability
 */

export const appStyles = {
  container: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    backgroundColor: 'var(--color-ground)',
    color: 'var(--color-text-primary)',
  } as React.CSSProperties,

  header: {
    height: '56px',
    flexShrink: 0,
    borderBottom: '1px solid var(--color-border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 20px',
    backgroundColor: 'var(--color-surface)',
    zIndex: 40,
  } as React.CSSProperties,

  logo: {
    container: {
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
    } as React.CSSProperties,
    
    icon: {
      width: '28px',
      height: '28px',
      borderRadius: '8px',
      backgroundColor: 'var(--color-primary)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    } as React.CSSProperties,
    
    title: {
      fontSize: '15px',
      fontWeight: 600,
      letterSpacing: '-0.02em',
    } as React.CSSProperties,
    
    badge: {
      fontSize: '11px',
      backgroundColor: 'var(--color-primary-subtle)',
      color: 'var(--color-primary-text)',
      padding: '2px 8px',
      borderRadius: '9999px',
      fontWeight: 500,
      letterSpacing: '0.02em',
    } as React.CSSProperties,
  },

  statusButton: (status: 'connected' | 'disconnected' | 'reconnecting' | 'checking') => {
    const colors = {
      connected: {
        bg: 'var(--color-success-subtle)',
        border: 'var(--color-success)',
        text: 'var(--color-success)',
      },
      disconnected: {
        bg: 'var(--color-error-subtle)',
        border: 'var(--color-error)',
        text: 'var(--color-error)',
      },
      reconnecting: {
        bg: 'var(--color-surface-raised)',
        border: 'var(--color-border)',
        text: 'var(--color-warning)',
      },
      checking: {
        bg: 'var(--color-surface-raised)',
        border: 'var(--color-border)',
        text: 'var(--color-warning)',
      },
    }[status]

    return {
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      fontSize: '12px',
      padding: '5px 12px',
      borderRadius: '9999px',
      backgroundColor: colors.bg,
      border: `1px solid ${colors.border}`,
      cursor: (status === 'reconnecting' || status === 'checking') ? 'not-allowed' : 'pointer',
      fontFamily: 'inherit',
      transition: 'all 150ms ease-out',
    } as React.CSSProperties
  },

  statusDot: (status: 'connected' | 'disconnected' | 'reconnecting' | 'checking') => {
    const colors = {
      connected: 'var(--color-success)',
      disconnected: 'var(--color-error)',
      reconnecting: 'var(--color-warning)',
      checking: 'var(--color-warning)',
    }[status]

    return {
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      backgroundColor: colors,
      flexShrink: 0,
      animation: (status === 'reconnecting' || status === 'checking') ? 'pulse 1s infinite' : 'none',
    } as React.CSSProperties
  },

  statusLabel: (status: 'connected' | 'disconnected' | 'reconnecting' | 'checking') => {
    const colors = {
      connected: 'var(--color-success)',
      disconnected: 'var(--color-error)',
      reconnecting: 'var(--color-warning)',
      checking: 'var(--color-warning)',
    }[status]

    return {
      fontWeight: 500,
      color: colors,
    } as React.CSSProperties
  },

  bodyContainer: (isDragging: boolean) => ({
    flex: 1,
    display: 'flex',
    flexDirection: 'row',
    overflow: 'hidden',
    minHeight: 0,
    userSelect: isDragging ? 'none' : 'auto',
  } as React.CSSProperties),

  panel: {
    left: (width: number | null) => ({
      width: width !== null ? `${width}px` : '30%',
      flexShrink: 0,
      overflowY: 'auto',
      borderRight: 'none',
      padding: '20px 16px',
      display: 'flex',
      flexDirection: 'column',
      gap: '20px',
    } as React.CSSProperties),

    center: {
      flex: 1,
      overflowY: 'auto',
      padding: '20px 20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '20px',
      minWidth: 0,
    } as React.CSSProperties,

    right: (width: number | null) => ({
      width: width !== null ? `${width}px` : '30%',
      flexShrink: 0,
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
    } as React.CSSProperties),
  },

  divider: {
    base: {
      width: '4px',
      flexShrink: 0,
      backgroundColor: 'transparent',
      cursor: 'col-resize',
      transition: 'background-color 150ms ease',
      zIndex: 10,
    } as React.CSSProperties,
    
    left: {
      borderRight: '1px solid var(--color-border)',
    } as React.CSSProperties,
    
    right: {
      borderLeft: '1px solid var(--color-border)',
    } as React.CSSProperties,
  },

  emptyState: {
    container: {
      flex: 1,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '300px',
      textAlign: 'center',
      color: 'var(--color-text-tertiary)',
      padding: '40px 24px',
    } as React.CSSProperties,
    
    icon: {
      width: '52px',
      height: '52px',
      borderRadius: '14px',
      backgroundColor: 'var(--color-surface)',
      border: '1px solid var(--color-border)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      margin: '0 auto 16px',
    } as React.CSSProperties,
  },

  configCard: {
    backgroundColor: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: '12px',
    padding: '14px 18px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    minWidth: 0,
    overflow: 'hidden',
  } as React.CSSProperties,

  badge: {
    fontSize: '12px',
    fontWeight: 500,
    color: 'var(--color-primary-text)',
    backgroundColor: 'var(--color-primary-subtle)',
    padding: '3px 10px',
    borderRadius: '9999px',
  } as React.CSSProperties,
}
