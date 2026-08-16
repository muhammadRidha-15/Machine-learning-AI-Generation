import { useState } from 'react'
import { usePipelineStore } from './stores/pipeline'
import { CSVUploader } from './features/upload/components/CSVUploader'
import { DatasetProfile } from './shared/components/DatasetProfile'
import { PipelinePanel } from './features/pipeline/components/PipelinePanel'
import { ChatPanel } from './features/chat/components/ChatPanel'
import { SettingsModal } from './features/settings/components/SettingsModal'
import { useAIStatus, useResizablePanel } from './shared/hooks'
import { LABEL_STYLE, AI_STATUS_LABELS } from './shared/constants'
import { appStyles } from './App.styles'
import './App.css'

export default function App() {
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const targetColumn = usePipelineStore((s) => s.targetColumn)
  const setTargetColumn = usePipelineStore((s) => s.setTargetColumn)
  const targetColumns = usePipelineStore((s) => s.targetColumns)
  const goalMode = usePipelineStore((s) => s.goalMode)
  const objectiveExplanation = usePipelineStore((s) => s.objectiveExplanation)
  const isInterpretingObjective = usePipelineStore((s) => s.isInterpretingObjective)
  const interpretObjective = usePipelineStore((s) => s.interpretObjective)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [objectiveInput, setObjectiveInput] = useState('')

  // Custom hooks
  const { status: aiStatus, reconnect: handleReconnect, refresh: initConnectionStatus } = useAIStatus()
  const { leftW, rightW, isDragging, containerRef, onDividerMouseDown } = useResizablePanel()

  const statusLabel = AI_STATUS_LABELS[aiStatus]

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--color-ground)', color: 'var(--color-text-primary)' }}>

      {/* ── HEADER ── */}
      <header style={appStyles.header}>
        {/* Left — logo */}
        <div style={appStyles.logo.container}>
          <div style={appStyles.logo.icon}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="1" y="3" width="12" height="2" rx="1" fill="white" opacity="0.9"/>
              <rect x="1" y="6.5" width="9" height="2" rx="1" fill="white" opacity="0.7"/>
              <rect x="1" y="10" width="6" height="2" rx="1" fill="white" opacity="0.5"/>
            </svg>
          </div>
          <span style={appStyles.logo.title}>MLFlow Studio</span>
          <span style={appStyles.logo.badge}>M1</span>
        </div>

        {/* Right — status + settings */}
        <div style={appStyles.logo.container}>
          {/* Status / Reconnect button */}
          <button
            onClick={handleReconnect}
            title={aiStatus === 'connected' ? 'Klik untuk cek ulang koneksi' : 'Klik untuk reconnect'}
            disabled={aiStatus === 'reconnecting' || aiStatus === 'checking'}
            style={appStyles.statusButton(aiStatus)}
          >
            <span style={appStyles.statusDot(aiStatus)} />
            <span style={appStyles.statusLabel(aiStatus)}>
              {statusLabel}
            </span>
          </button>

          {/* Settings gear */}
          <button
            onClick={() => setSettingsOpen(true)}
            title="Pengaturan"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-ground)',
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 150ms ease-out',
            }}
            onMouseEnter={e => {
              e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
              e.currentTarget.style.color = 'var(--color-text-primary)'
            }}
            onMouseLeave={e => {
              e.currentTarget.style.backgroundColor = 'var(--color-ground)'
              e.currentTarget.style.color = 'var(--color-text-secondary)'
            }}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M7 9a2 2 0 100-4 2 2 0 000 4z" stroke="currentColor" strokeWidth="1.4"/>
              <path d="M11.5 7a4.5 4.5 0 00-.07-.78l1.2-.93-1-1.73-1.43.52a4.5 4.5 0 00-1.35-.78L8.5 2h-2l-.35 1.3a4.5 4.5 0 00-1.35.78L3.37 3.56l-1 1.73 1.2.93A4.5 4.5 0 003.5 7c0 .27.02.53.07.78l-1.2.93 1 1.73 1.43-.52c.41.31.86.56 1.35.78L5.5 12h2l.35-1.3c.49-.22.94-.47 1.35-.78l1.43.52 1-1.73-1.2-.93c.05-.25.07-.51.07-.78z" stroke="currentColor" strokeWidth="1.4"/>
            </svg>
          </button>
        </div>
      </header>

      {/* ── BODY: 3-KOLOM RESIZABLE ── */}
      <div
        ref={containerRef}
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'row',
          overflow: 'hidden',
          minHeight: 0,
          userSelect: isDragging ? 'none' : 'auto',
        }}
      >

        {/* ── LEFT PANEL — Dataset ── */}
        <div style={{
          width: leftW !== null ? `${leftW}px` : '30%',
          flexShrink: 0,
          overflowY: 'auto',
          borderRight: 'none',
          padding: '20px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}>
          <section>
            <h2 style={LABEL_STYLE}>Dataset</h2>
            <CSVUploader />
          </section>

          {datasetProfile && (
            <section>
              <h2 style={LABEL_STYLE}>Profil</h2>
              <DatasetProfile />
            </section>
          )}
        </div>

        {/* ── DIVIDER LEFT ── */}
        <div
          style={{ ...appStyles.divider.base, ...appStyles.divider.left }}
          onMouseDown={onDividerMouseDown('left')}
          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--color-primary) 40%, transparent)' }}
          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent' }}
        />

        {/* ── CENTER PANEL — Pipeline ── */}
        <div style={{
          flex: 1,
          overflowY: 'auto',
          padding: '20px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          minWidth: 0,
        }}>
          {!datasetProfile ? (
            <div style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: '300px',
              textAlign: 'center',
              color: 'var(--color-text-tertiary)',
              padding: '40px 24px',
            }}>
              <div style={{
                width: '52px',
                height: '52px',
                borderRadius: '14px',
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px',
              }}>
                <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
                  <rect x="3" y="5" width="16" height="3" rx="1.5" fill="var(--color-text-tertiary)" opacity="0.35"/>
                  <rect x="3" y="10" width="12" height="3" rx="1.5" fill="var(--color-text-tertiary)" opacity="0.5"/>
                  <rect x="3" y="15" width="8" height="3" rx="1.5" fill="var(--color-text-tertiary)" opacity="0.7"/>
                </svg>
              </div>
              <p style={{ fontSize: '14px', fontWeight: 500, color: 'var(--color-text-secondary)', margin: '0 0 6px' }}>
                Belum ada dataset
              </p>
              <p style={{ fontSize: '13px', margin: 0, lineHeight: 1.6 }}>
                Upload file CSV di panel kiri<br />untuk memulai analisis pipeline
              </p>
            </div>
          ) : (
            <>
              {/* Konfigurasi */}
              <section>
                <h2 style={LABEL_STYLE}>Konfigurasi</h2>
                <div style={{
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '12px',
                  padding: '14px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  minWidth: 0,
                  overflow: 'hidden',
                }}>
                  {/* Row 1: Tipe masalah */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)', flexShrink: 0 }}>Tipe masalah:</span>
                    <span style={{
                      fontSize: '12px',
                      fontWeight: 500,
                      color: 'var(--color-primary-text)',
                      backgroundColor: 'var(--color-primary-subtle)',
                      padding: '3px 10px',
                      borderRadius: '9999px',
                    }}>
                      {datasetProfile.problem_type ?? 'Unknown'}
                    </span>
                  </div>

                  {/* Row 2: Objective input */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
                    <label style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>Tujuan analisis:</label>
                    <div style={{ display: 'flex', gap: '6px', minWidth: 0 }}>
                      <input
                        type="text"
                        value={objectiveInput}
                        onChange={e => setObjectiveInput(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && objectiveInput.trim()) interpretObjective(objectiveInput.trim()) }}
                        placeholder="cth: prediksi churn pelanggan, clustering pelanggan..."
                        disabled={isInterpretingObjective}
                        style={{
                          flex: '1 1 auto',
                          minWidth: 0,
                          fontSize: '13px',
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: '1px solid var(--color-border)',
                          backgroundColor: 'var(--color-ground)',
                          color: 'var(--color-text-primary)',
                          fontFamily: 'inherit',
                          outline: 'none',
                        }}
                      />
                      <button
                        onClick={() => { if (objectiveInput.trim()) interpretObjective(objectiveInput.trim()) }}
                        disabled={isInterpretingObjective || !objectiveInput.trim()}
                        style={{
                          flexShrink: 0,
                          padding: '5px 12px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: 'var(--color-primary)',
                          color: '#fff',
                          fontSize: '13px',
                          cursor: 'pointer',
                          opacity: (isInterpretingObjective || !objectiveInput.trim()) ? 0.5 : 1,
                        }}
                      >
                        {isInterpretingObjective ? '...' : '➤'}
                      </button>
                    </div>
                    {/* Explanation bubble */}
                    {objectiveExplanation && (
                      <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: 0, fontStyle: 'italic' }}>
                        {objectiveExplanation}
                      </p>
                    )}
                  </div>

                  {/* Row 3: Target column — conditional on goalMode */}
                  {(!goalMode || goalMode === 'specific') && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 auto' }}>
                      <label style={{ fontSize: '13px', color: 'var(--color-text-secondary)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                        Kolom target:
                      </label>
                      <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                        <select
                          value={targetColumn ?? ''}
                          onChange={e => setTargetColumn(e.target.value)}
                          style={{
                            fontSize: '13px',
                            padding: '5px 10px',
                            borderRadius: '8px',
                            border: '1px solid var(--color-border)',
                            backgroundColor: 'var(--color-ground)',
                            color: 'var(--color-text-primary)',
                            fontFamily: 'inherit',
                            cursor: 'pointer',
                            outline: 'none',
                            minWidth: 0,
                            maxWidth: '100%',
                            width: '100%',
                          }}
                        >
                          <option value="">-- Pilih kolom --</option>
                          {datasetProfile.columns.map(col => (
                            <option key={col} value={col}>{col}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                  {goalMode === 'whole_data' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{
                        fontSize: '12px',
                        fontWeight: 500,
                        color: 'var(--color-primary-text)',
                        backgroundColor: 'var(--color-primary-subtle)',
                        padding: '3px 10px',
                        borderRadius: '9999px',
                      }}>
                        Mode: Analisis seluruh data
                      </span>
                    </div>
                  )}
                  {goalMode === 'multi' && targetColumns.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                      <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)', flexShrink: 0 }}>Target:</span>
                      {targetColumns.map(col => (
                        <span key={col} style={{
                          fontSize: '12px',
                          fontWeight: 500,
                          color: 'var(--color-primary-text)',
                          backgroundColor: 'var(--color-primary-subtle)',
                          padding: '3px 10px',
                          borderRadius: '9999px',
                        }}>
                          {col}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* Pipeline Steps */}
              <section>
                <h2 style={LABEL_STYLE}>Pipeline Steps</h2>
                <PipelinePanel />
              </section>
            </>
          )}
        </div>

        {/* ── DIVIDER RIGHT ── */}
        <div
          style={{ ...appStyles.divider.base, ...appStyles.divider.right }}
          onMouseDown={onDividerMouseDown('right')}
          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--color-primary) 40%, transparent)' }}
          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent' }}
        />

        {/* ── RIGHT PANEL — AI Chat ── */}
        <div style={{ width: rightW !== null ? `${rightW}px` : '30%', flexShrink: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <ChatPanel />
        </div>
      </div>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={initConnectionStatus}
      />
    </div>
  )
}
