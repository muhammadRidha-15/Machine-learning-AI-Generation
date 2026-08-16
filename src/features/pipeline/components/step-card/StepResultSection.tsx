import type { StepResult } from '../../../../types'

interface StepResultSectionProps {
  result: StepResult | null
}

export function StepResultSection({ result }: StepResultSectionProps) {
  if (!result) return null

  return (
    <div style={{
      padding: '14px 20px',
      borderBottom: '1px solid var(--color-border)',
      backgroundColor: result.success ? 'var(--color-success-subtle)' : 'var(--color-error-subtle)',
    }}>
      <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginBottom: '6px' }}>
        Waktu eksekusi: {result.execution_time_ms}ms
      </div>
      {result.success && result.stdout && (
        <pre style={{
          margin: 0,
          fontSize: '12px',
          color: 'var(--color-success)',
          fontFamily: 'GeistMono Variable, monospace',
          whiteSpace: 'pre-wrap',
        }}>
          {result.stdout}
        </pre>
      )}
      {!result.success && result.stderr && (
        <pre style={{
          margin: 0,
          fontSize: '12px',
          color: 'var(--color-error)',
          fontFamily: 'GeistMono Variable, monospace',
          whiteSpace: 'pre-wrap',
        }}>
          {result.stderr}
        </pre>
      )}
    </div>
  )
}
