/**
 * Style Helper Functions
 * @deprecated Legacy inline style factories. Use atomic UI primitives from `src/shared/components/ui` instead.
 */

import type React from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'danger'

export const createButtonStyle = (
  variant: ButtonVariant,
  disabled = false
): React.CSSProperties => ({
  padding: '8px 24px',
  borderRadius: 'var(--radius-md)',
  border: variant === 'secondary' ? '1px solid var(--color-border)' : 'none',
  backgroundColor: disabled
    ? 'var(--color-border)'
    : variant === 'primary'
      ? 'var(--color-primary)'
      : variant === 'danger'
        ? 'var(--color-error)'
        : 'transparent',
  color: disabled ? 'var(--color-text-tertiary)' : 'white',
  fontSize: '14px',
  fontWeight: 500,
  cursor: disabled ? 'not-allowed' : 'pointer',
  fontFamily: 'inherit',
  transition: 'all 150ms ease-out',
})

export const createSmallButtonStyle = (
  variant: ButtonVariant,
  disabled = false
): React.CSSProperties => ({
  fontSize: '12px',
  padding: '4px 12px',
  borderRadius: 'var(--radius-sm)',
  border: '1px solid var(--color-border)',
  backgroundColor: disabled
    ? 'var(--color-border)'
    : variant === 'primary'
      ? 'var(--color-primary)'
      : 'transparent',
  color: disabled
    ? 'var(--color-text-tertiary)'
    : variant === 'primary'
      ? 'white'
      : 'var(--color-accent, var(--color-primary))',
  cursor: disabled ? 'not-allowed' : 'pointer',
  fontFamily: 'inherit',
  opacity: disabled ? 0.5 : 1,
})

export const createCardStyle = (
  elevated = false,
  success = false
): React.CSSProperties => ({
  backgroundColor: success ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
  border: `1px solid ${success ? 'var(--color-primary)' : 'var(--color-border)'}`,
  borderRadius: 'var(--radius-lg)',
  overflow: 'hidden',
  boxShadow: elevated ? '0 2px 8px rgba(0,0,0,0.1)' : 'none',
})

export const createInputStyle = (disabled = false): React.CSSProperties => ({
  fontSize: '14px',
  padding: '8px 12px',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--color-border)',
  backgroundColor: 'var(--color-ground)',
  color: 'var(--color-text-primary)',
  fontFamily: 'inherit',
  outline: 'none',
  cursor: disabled ? 'not-allowed' : 'text',
  opacity: disabled ? 0.6 : 1,
})

export const createSelectStyle = (): React.CSSProperties => ({
  fontSize: '14px',
  padding: '8px 12px',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--color-border)',
  backgroundColor: 'var(--color-ground)',
  color: 'var(--color-text-primary)',
  fontFamily: 'inherit',
  cursor: 'pointer',
  outline: 'none',
})

export const createIconButtonStyle = (
  defaultColors: { bg: string; color: string }
): React.CSSProperties => ({
  width: '32px',
  height: '32px',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--color-border)',
  backgroundColor: defaultColors.bg,
  color: defaultColors.color,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  transition: 'all 150ms ease-out',
})
