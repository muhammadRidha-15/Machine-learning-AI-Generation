import React, { useState } from 'react'
import { BiSolidZap } from 'react-icons/bi'
import type { TokenUsage } from '../../types'

interface TokenBadgeProps {
  usage: TokenUsage
  onReset?: () => void
}

export const TokenBadge: React.FC<TokenBadgeProps> = ({ usage, onReset }) => {
  const [showTooltip, setShowTooltip] = useState(false)

  const formattedTokens = usage.total_tokens >= 1_000_000
    ? `${(usage.total_tokens / 1_000_000).toFixed(2)}M`
    : usage.total_tokens >= 1_000
    ? `${(usage.total_tokens / 1_000).toFixed(1)}k`
    : `${usage.total_tokens}`

  const formattedCost = usage.estimated_cost_usd < 0.0001 && usage.total_tokens > 0
    ? '< $0.0001'
    : `$${usage.estimated_cost_usd.toFixed(4)}`

  return (
    <div
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 10px',
          borderRadius: '8px',
          backgroundColor: 'rgba(255, 255, 255, 0.04)',
          border: '1px solid var(--color-border)',
          fontSize: '12px',
          fontWeight: 500,
          color: 'var(--color-text-secondary)',
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'all 0.15s ease',
        }}
      >
        <BiSolidZap style={{ fontSize: '13px', color: '#eab308' }} />
        <span>{formattedTokens} tokens</span>
        <span style={{ color: 'var(--color-border)' }}>|</span>
        <span style={{ color: '#10b981', fontWeight: 600 }}>{formattedCost}</span>
      </div>

      {showTooltip && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            paddingTop: '4px',
            zIndex: 100,
          }}
        >
          <div
            style={{
              width: '220px',
              padding: '12px',
              borderRadius: '10px',
              backgroundColor: 'var(--color-surface-raised, #ffffff)',
              border: '1px solid var(--color-border, #e5e7eb)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
              fontSize: '12px',
              color: 'var(--color-text-primary, #111827)',
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: '8px', color: 'var(--color-text-primary, #111827)', borderBottom: '1px solid var(--color-border, #e5e7eb)', paddingBottom: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Token & Cost Usage</span>
              {onReset && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    onReset()
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--color-text-secondary, #6b7280)',
                    cursor: 'pointer',
                    fontSize: '11px',
                    textDecoration: 'underline',
                    padding: 0,
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--color-danger, #ef4444)')}
                  onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--color-text-secondary, #6b7280)')}
                  title="Reset usage counter"
                >
                  Reset
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-text-secondary, #6b7280)' }}>Prompt Tokens:</span>
                <span style={{ fontFamily: 'monospace' }}>{usage.prompt_tokens.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--color-text-secondary, #6b7280)' }}>Completion Tokens:</span>
                <span style={{ fontFamily: 'monospace' }}>{usage.completion_tokens.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--color-border, #e5e7eb)', paddingTop: '5px', marginTop: '2px', fontWeight: 600 }}>
                <span style={{ color: 'var(--color-text-secondary, #6b7280)' }}>Total Tokens:</span>
                <span style={{ fontFamily: 'monospace', color: 'var(--color-text-primary, #111827)' }}>{usage.total_tokens.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', background: 'var(--color-success-subtle, rgba(16, 185, 129, 0.1))', padding: '4px 6px', borderRadius: '4px' }}>
                <span style={{ color: 'var(--color-success, #10b981)', fontWeight: 500 }}>Est. Cost:</span>
                <span style={{ fontFamily: 'monospace', color: 'var(--color-success, #10b981)', fontWeight: 600 }}>{formattedCost}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
