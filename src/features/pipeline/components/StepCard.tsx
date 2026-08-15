import { useState, useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { usePipelineStore } from '../../../stores/pipeline'
import type { PlannedStep, StepResult, RegenerateResult } from '../../../types'
import { STEP_TECHNIQUES } from '../../../types'

interface StepCardProps {
  step: PlannedStep
  locked?: boolean
}

export function StepCard({ step, locked = false }: StepCardProps) {
  const [script, setScript] = useState<string | null>(step.generated_script ?? null)
  const [result, setResult] = useState<StepResult | null>(step.execution_result ?? null)
  const [scriptVisible, setScriptVisible] = useState(false)
  const [previewVisible, setPreviewVisible] = useState(false)
  const [explanationVisible, setExplanationVisible] = useState(true)
  const [editMode, setEditMode] = useState(false)
  const [editedScript, setEditedScript] = useState('')
  const [decided, setDecided] = useState(Boolean(step.user_decision))
  const [running, setRunning] = useState(step.status === 'running')

  const techniques = STEP_TECHNIQUES[step.step_type as keyof typeof STEP_TECHNIQUES] ?? []
  const [selectedTechnique, setSelectedTechnique] = useState<string>(techniques[0] ?? '')
  const [pendingTechnique, setPendingTechnique] = useState<string | null>(null)

  const { approveStep, skipStep, runStep, isLoading, regenerateStep } = usePipelineStore()

  useEffect(() => {
    setScript(step.generated_script ?? null)
    setResult(step.execution_result ?? null)
    setDecided(Boolean(step.user_decision))
    setRunning(step.status === 'running')
  }, [step])

  useEffect(() => {
    const unlisten = listen<string>('step:script_ready', (event) => {
      setScript(event.payload)
      setScriptVisible(true)
    })
    return () => { unlisten.then(f => f()) }
  }, [])

  useEffect(() => {
    const unlisten = listen<RegenerateResult>('step:regenerated', (event) => {
      if (event.payload.step_id === step.id) {
        setScript(event.payload.script)
        setScriptVisible(true)
        setResult(null)
        setDecided(false)
      }
    })
    return () => { unlisten.then(f => f()) }
  }, [step.id])

  async function handleRun() {
    if (locked) return
    setRunning(true)
    const r = await runStep(step.id, step.step_type)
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
    if (locked) return
    setDecided(true)
    await approveStep(step.id)
  }

  async function handleSkip() {
    if (locked) return
    setDecided(true)
    await skipStep(step.id)
  }

  async function handleDownloadDataset() {
    if (!result?.output_csv_path) return
    try {
      const dest = await save({
        defaultPath: `dataset_${step.step_type}.csv`,
        filters: [{ name: 'CSV File', extensions: ['csv'] }]
      })
      if (dest) {
        await invoke('cmd_export_file', { destPath: dest, sourcePath: result.output_csv_path, content: null })
      }
    } catch (e) {
      console.error('Failed to export dataset:', e)
    }
  }

  async function handleDownloadScript() {
    if (!script) return
    try {
      const dest = await save({
        defaultPath: `script_${step.step_type}.py`,
        filters: [{ name: 'Python Script', extensions: ['py'] }]
      })
      if (dest) {
        await invoke('cmd_export_file', { destPath: dest, sourcePath: null, content: script })
      }
    } catch (e) {
      console.error('Failed to export script:', e)
    }
  }

  const currentStatus = step.status === 'running' || running
    ? 'running'
    : result
    ? result.success ? 'success' : 'failed'
    : step.status

  const statusColor = {
    success: 'var(--color-success)',
    failed: 'var(--color-error)',
    running: 'var(--color-warning)',
    pending: 'var(--color-text-tertiary)',
    skipped: 'var(--color-text-tertiary)',
  }[currentStatus] || 'var(--color-text-tertiary)'

  const statusLabel = locked
    ? '🔒 Menunggu step sebelumnya'
    : {
        success: '✅ Berhasil',
        failed: '❌ Gagal',
        running: '⏳ Berjalan...',
        pending: '⏳ Menunggu',
        skipped: '⏭ Skips',
      }[currentStatus] || '⏳ Menunggu'

  const sampleData = result?.new_profile?.sample ?? []
  const sampleColumns = sampleData.length > 0 ? Object.keys(sampleData[0]) : []

  return (
    <div style={{
      backgroundColor: 'var(--color-surface)',
      border: `1px solid ${result?.success ? 'var(--color-primary)' : 'var(--color-border)'}`,
      borderRadius: '12px',
      overflow: 'hidden',
      opacity: locked ? 0.5 : 1,
      cursor: locked ? 'not-allowed' : 'default',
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              {step.step_name}
            </span>
            <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
              {step.step_type}
            </span>
          </div>
          {step.reason && (
            <div style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', fontStyle: 'italic', marginTop: '2px' }}>
              {step.reason}
            </div>
          )}
        </div>
        <span style={{ fontSize: '12px', fontWeight: 500, color: statusColor }}>
          {statusLabel}
        </span>
      </div>

      {/* Technique selector */}
      {!locked && techniques.length > 0 && (
        <div style={{
          padding: '10px 20px',
          borderBottom: '1px solid var(--color-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ fontSize: '13px', color: 'var(--color-text-secondary)', flexShrink: 0 }}>
              Teknik:
            </label>
            <select
              value={selectedTechnique}
              onChange={(e) => setSelectedTechnique(e.target.value)}
              disabled={!!pendingTechnique}
              style={{
                fontSize: '13px',
                padding: '4px 8px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-ground)',
                color: 'var(--color-text-primary)',
                fontFamily: 'inherit',
                cursor: 'pointer',
                outline: 'none',
                flex: '1 1 auto',
                maxWidth: '200px',
              }}
            >
              {techniques.map((t: string) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <button
              onClick={() => setPendingTechnique(selectedTechnique)}
              disabled={!!pendingTechnique || selectedTechnique === techniques[0]}
              style={{
                fontSize: '12px',
                padding: '4px 10px',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'transparent',
                color: 'var(--color-accent, var(--color-primary))',
                cursor: (!!pendingTechnique || selectedTechnique === techniques[0]) ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                opacity: (!!pendingTechnique || selectedTechnique === techniques[0]) ? 0.5 : 1,
              }}
            >
              Ganti Teknik
            </button>
          </div>

          {/* Inline confirm box */}
          {pendingTechnique && (
            <div style={{
              padding: '10px 14px',
              borderRadius: '8px',
              border: '1px solid var(--color-primary)',
              backgroundColor: 'var(--color-primary-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}>
              <span style={{ fontSize: '13px', color: 'var(--color-text-primary)' }}>
                Ganti teknik ke <strong>{pendingTechnique}</strong>?
                Script akan di-generate ulang dan status step kembali ke pending.
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={async () => {
                    await regenerateStep(step.id, step.step_type, pendingTechnique)
                    setPendingTechnique(null)
                  }}
                  style={{
                    padding: '5px 14px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--color-primary)',
                    color: 'white',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  ✓ Lanjutkan
                </button>
                <button
                  onClick={() => setPendingTechnique(null)}
                  style={{
                    padding: '5px 14px',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'transparent',
                    color: 'var(--color-text-secondary)',
                    fontSize: '13px',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  ✗ Batal
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* AI Explanation section */}
      {!locked && (result?.explanation || step.reason) && (
        <div style={{
          padding: '12px 20px',
          borderBottom: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-surface-raised)',
        }}>
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', marginBottom: explanationVisible ? '6px' : 0 }}
            onClick={() => setExplanationVisible(v => !v)}
          >
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-primary-text)' }}>
              💡 Penjelasan AI & Detail Olah Data
            </span>
            <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
              {explanationVisible ? '▲' : '▼'}
            </span>
          </div>
          {explanationVisible && (
            <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
              {result?.explanation || step.reason}
            </p>
          )}
        </div>
      )}

      {/* Script section */}
      {!locked && script && (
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
      {!locked && result && (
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

      {/* DataFrame preview section */}
      {!locked && result?.success && sampleData.length > 0 && (
        <div style={{ borderBottom: '1px solid var(--color-border)' }}>
          <div
            style={{
              padding: '10px 20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              cursor: 'pointer',
              backgroundColor: 'var(--color-surface-raised)',
            }}
            onClick={() => setPreviewVisible(v => !v)}
          >
            <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500 }}>
              📊 Preview Data (5 baris)
            </span>
            <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
              {previewVisible ? '▲' : '▼'}
            </span>
          </div>

          {previewVisible && (
            <div style={{ overflowX: 'auto', maxHeight: '200px', padding: '12px 20px' }}>
              <table style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '11px',
                fontFamily: 'GeistMono Variable, monospace',
                textAlign: 'left',
              }}>
                <thead>
                  <tr>
                    {sampleColumns.map((col) => (
                      <th key={col} style={{
                        padding: '6px 10px',
                        borderBottom: '1px solid var(--color-border)',
                        color: 'var(--color-text-secondary)',
                        whiteSpace: 'nowrap',
                      }}>
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sampleData.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {sampleColumns.map((col) => (
                        <td key={col} style={{
                          padding: '6px 10px',
                          borderBottom: '1px solid var(--color-border)',
                          color: 'var(--color-text-primary)',
                          whiteSpace: 'nowrap',
                        }}>
                          {String(row[col] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Action / Download Bar */}
      {!locked && (
        <div style={{
          padding: '12px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderTop: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-surface)',
          flexWrap: 'wrap',
          gap: '8px',
        }}>
          {/* Download buttons */}
          <div style={{ display: 'flex', gap: '8px' }}>
            {script && (
              <button
                onClick={handleDownloadScript}
                title="Download kode Python (.py)"
                style={{
                  fontSize: '12px',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-ground)',
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                📥 Download Kode (.py)
              </button>
            )}
            {result?.output_csv_path && (
              <button
                onClick={handleDownloadDataset}
                title="Download dataset hasil step ini (.csv)"
                style={{
                  fontSize: '12px',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-ground)',
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                📥 Download Dataset (.csv)
              </button>
            )}
          </div>

          {/* Action buttons — Run / Decision */}
          <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
            {!result && !decided && (
              <button
                onClick={handleRun}
                disabled={running || isLoading}
                style={{
                  padding: '7px 18px',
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
            )}
            {result && !decided && (
              <>
                <button
                  onClick={handleSkip}
                  disabled={isLoading}
                  style={{
                    padding: '7px 16px',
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
                    padding: '7px 18px',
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
              </>
            )}
            {decided && (
              <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', alignSelf: 'center' }}>
                Keputusan dicatat
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
