import { useState, useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { usePipelineStore } from '../store/pipeline'
import type { StepResult } from '../types'

interface StepCardProps {
  stepType: string
  stepName: string
}

export function StepCard({ stepType, stepName }: StepCardProps) {
  const [script, setScript] = useState<string | null>(null)
  const [result, setResult] = useState<StepResult | null>(null)
  const [scriptVisible, setScriptVisible] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [editedScript, setEditedScript] = useState('')
  const [decided, setDecided] = useState(false)
  const [running, setRunning] = useState(false)

  const { approveStep, skipStep, runStep, isLoading } = usePipelineStore()

  useEffect(() => {
    const unlisten = listen<string>('step:script_ready', (event) => {
      setScript(event.payload)
      setScriptVisible(true)
    })
    return () => { unlisten.then(f => f()) }
  }, [])

  async function handleRun() {
    setRunning(true)
    const r = await runStep(stepType)
    if (r) {
      setResult(r)
      if (r.generated_script) {
        setScript(r.generated_script)
        setScriptVisible(true)
      }
    }
    setRunning(false)
  }

  async function handleApprove() {
    setDecided(true)
    await approveStep(stepType)
  }

  async function handleSkip() {
    setDecided(true)
    await skipStep(stepType)
  }

  const statusColor = result
    ? result.success ? 'var(--color-success)' : 'var(--color-error)'
    : 'var(--color-text-tertiary)'

  const statusLabel = result
    ? result.success ? '✅ Berhasil' : '❌ Gagal'
    : running ? '⏳ Berjalan...' : '⏳ Menunggu'

  return (
    <div style={{
      backgroundColor: 'var(--color-surface)',
      border: `1px solid ${result?.success ? 'var(--color-primary)' : 'var(--color-border)'}`,
      borderRadius: '12px',
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        padding: '14px 20px',
        borderBottom: '1px solid var(--color-border)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: result?.success ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
      }}>
        <div>
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            {stepName}
          </span>
          <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', marginLeft: '8px' }}>
            {stepType}
          </span>
        </div>
        <span style={{ fontSize: '12px', fontWeight: 500, color: statusColor }}>
          {statusLabel}
        </span>
      </div>

      {/* Script section */}
      {script && (
        <div style={{ borderBottom: '1px solid var(--color-border)' }}>
          <div
            style={{
              padding: '10px 20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              cursor: 'pointer',
            }}
            onClick={() => setScriptVisible(v => !v)}
          >
            <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
              📝 Generated Script
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={(e) => { e.stopPropagation(); setEditMode(m => !m); setEditedScript(script) }}
                style={{
                  fontSize: '12px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  color: 'var(--color-accent)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                {editMode ? 'Preview' : '✏️ Edit'}
              </button>
              <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
                {scriptVisible ? '▲' : '▼'}
              </span>
            </div>
          </div>

          {scriptVisible && (
            editMode ? (
              <textarea
                value={editedScript}
                onChange={e => setEditedScript(e.target.value)}
                style={{
                  width: '100%',
                  minHeight: '200px',
                  padding: '16px 20px',
                  fontFamily: 'GeistMono Variable, Fira Code, monospace',
                  fontSize: '12px',
                  lineHeight: 1.6,
                  backgroundColor: '#111211',
                  color: '#F0F2F1',
                  border: 'none',
                  resize: 'vertical',
                  boxSizing: 'border-box',
                }}
              />
            ) : (
              <pre style={{
                margin: 0,
                padding: '16px 20px',
                backgroundColor: '#111211',
                color: '#F0F2F1',
                fontFamily: 'GeistMono Variable, Fira Code, monospace',
                fontSize: '12px',
                lineHeight: 1.6,
                overflowX: 'auto',
              }}>
                <code>{editMode ? editedScript : script}</code>
              </pre>
            )
          )}
        </div>
      )}

      {/* Result section */}
      {result && (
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
      )}

      {/* Action buttons — Jalankan (before result) */}
      {!result && !decided && (
        <div style={{
          padding: '14px 20px',
          display: 'flex',
          justifyContent: 'flex-end',
        }}>
          <button
            onClick={handleRun}
            disabled={running || isLoading}
            style={{
              padding: '8px 20px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: 'white',
              fontSize: '13px',
              fontWeight: 500,
              cursor: (running || isLoading) ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              opacity: (running || isLoading) ? 0.7 : 1,
            }}
          >
            {running ? '⏳ Berjalan...' : '▶ Jalankan Step'}
          </button>
        </div>
      )}

      {/* Action buttons — Approve/Skip (after result) */}
      {result && !decided && (
        <div style={{
          padding: '14px 20px',
          display: 'flex',
          gap: '10px',
          justifyContent: 'flex-end',
        }}>
          <button
            onClick={handleSkip}
            disabled={isLoading}
            style={{
              padding: '8px 18px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              fontSize: '13px',
              fontWeight: 500,
              cursor: isLoading ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              opacity: isLoading ? 0.5 : 1,
            }}
          >
            ❌ Skip
          </button>
          <button
            onClick={handleApprove}
            disabled={isLoading || !result?.success}
            style={{
              padding: '8px 20px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: result?.success ? 'var(--color-primary)' : 'var(--color-border)',
              color: result?.success ? 'white' : 'var(--color-text-tertiary)',
              fontSize: '13px',
              fontWeight: 500,
              cursor: (isLoading || !result?.success) ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              transition: 'background-color 150ms ease-out',
            }}
          >
            ✅ Lanjutkan
          </button>
        </div>
      )}

      {decided && (
        <div style={{
          padding: '12px 20px',
          fontSize: '13px',
          color: 'var(--color-text-tertiary)',
          textAlign: 'center',
        }}>
          Keputusan dicatat
        </div>
      )}
    </div>
  )
}
