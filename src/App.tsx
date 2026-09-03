import { useState, useEffect, useMemo } from 'react'
import { IoBulbSharp } from 'react-icons/io5'
import { open } from '@tauri-apps/plugin-dialog'
import { usePipelineStore } from './stores/pipeline'
import { generateLoadDataScript } from './stores/pipeline/datasetSlice'
import { PipelinePanel } from './features/pipeline/components/PipelinePanel'
import { PipelineToolbar } from './features/pipeline/components/PipelineToolbar'
import { FullEditorView } from './features/pipeline/components/full-edit/FullEditorView'
import { ChatPanel } from './features/chat/components/ChatPanel'
import { SettingsModal } from './features/settings/components/SettingsModal'
import { PromptPatchReviewModal } from './features/memory/PromptPatchReviewModal'
import { useAIStatus, useResizablePanel, useTokenUsage } from './shared/hooks'
import { TokenBadge } from './shared/components/TokenBadge'
import { MenuBar } from './shared/components/MenuBar'
import { LibraryManagerModal } from './features/library-manager'
import { LABEL_STYLE, AI_STATUS_LABELS } from './shared/constants'
import { appStyles } from './App.styles'
import { PlanModeSelector } from './features/pipeline/components/PlanModeSelector'
import { ObjectiveChangeConfirmModal } from './features/pipeline/components/ObjectiveChangeConfirmModal'
import { ActivityBar, type ActivityBarTab } from './shared/components/ActivityBar'
import { SidebarHeader } from './shared/components/SidebarHeader'
import { FilesView } from './shared/components/FilesView'
import { DataPreviewView } from './shared/components/DataPreviewView'
import { GraphicView } from './shared/components/GraphicView'
import { PipelineOutline } from './shared/components/PipelineOutline'
import type { PlannedStep } from './types'
import './App.css'

export default function App() {
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const csvPath = usePipelineStore((s) => s.csvPath)
  const secondaryFiles = usePipelineStore((s) => s.secondaryFiles)
  const targetColumn = usePipelineStore((s) => s.targetColumn)
  const targetColumns = usePipelineStore((s) => s.targetColumns)
  const goalMode = usePipelineStore((s) => s.goalMode)
  const objectiveExplanation = usePipelineStore((s) => s.objectiveExplanation)
  const isInterpretingObjective = usePipelineStore((s) => s.isInterpretingObjective)
  const interpretObjective = usePipelineStore((s) => s.interpretObjective)
  const resetPipeline = usePipelineStore((s) => s.resetPipeline)
  const uploadCSV = usePipelineStore((s) => s.uploadCSV)

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [libraryModalOpen, setLibraryModalOpen] = useState(false)
  const [objectiveInput, setObjectiveInput] = useState('')
  const [pendingNewObjective, setPendingNewObjective] = useState<string | null>(null)
  const [isObjectiveConfirmOpen, setIsObjectiveConfirmOpen] = useState(false)
  const [showTokenBadge, setShowTokenBadge] = useState(true)
  const [activeSidebarTab, setActiveSidebarTab] = useState<ActivityBarTab>('files')
  const [isFullEditMode, setIsFullEditMode] = useState(false)

  const handleObjectiveSubmit = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || isInterpretingObjective) return

    // If steps already planned, require confirmation to avoid accidental pipeline override
    if (plannedSteps.length > 0) {
      setPendingNewObjective(trimmed)
      setIsObjectiveConfirmOpen(true)
    } else {
      void interpretObjective(trimmed)
    }
  }

  const handleConfirmResetObjective = () => {
    if (pendingNewObjective) {
      usePipelineStore.setState({
        plannedSteps: [],
        steps: [],
        activeStepId: null,
        isAlgorithmLocked: false,
      })
      void interpretObjective(pendingNewObjective)
      setPendingNewObjective(null)
    }
    setIsObjectiveConfirmOpen(false)
  }

  const initialLoadStep = useMemo<PlannedStep | null>(() => {
    if (!datasetProfile) return null
    const [rows, cols] = datasetProfile.shape
    const script = generateLoadDataScript(csvPath, secondaryFiles)
    return {
      id: 'step-load-data-initial',
      step_type: 'load_data',
      step_name: 'Import & Load Data',
      step_order: 1,
      reason: 'Dataset telah dimuat ke memori session.',
      status: 'success',
      generated_script: script,
      execution_result: {
        success: true,
        stdout: '',
        stderr: '',
        output_csv_path: csvPath,
        new_profile: datasetProfile,
        execution_time_ms: 0,
        generated_script: script,
        provider_used: 'system',
        summary: `Dataset berhasil dimuat: ${rows} baris, ${cols} kolom`,
        rows_before: rows,
        rows_after: rows,
        cols_before: cols,
        cols_after: cols,
      },
    }
  }, [datasetProfile, csvPath, secondaryFiles])

  const displaySteps = plannedSteps.length > 0 ? plannedSteps : (initialLoadStep ? [initialLoadStep] : [])

  const handleNewFile = async () => {
    try {
      const selected = await open({
        filters: [{ name: 'CSV File', extensions: ['csv'] }],
        multiple: false,
      })
      if (selected && typeof selected === 'string') {
        await resetPipeline()
        await uploadCSV(selected)
      }
    } catch (err) {
      console.error('Error selecting file:', err)
    }
  }

  // Disable accidental reload via Ctrl+R / F5 / Cmd+R to prevent white screen data loss
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'F5' ||
        ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R'))
      ) {
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Custom hooks
  const { status: aiStatus, reconnect: handleReconnect, refresh: initConnectionStatus } = useAIStatus()
  const {
    leftW,
    rightW,
    showLeft,
    showRight,
    isDragging,
    containerRef,
    onDividerMouseDown,
    resetPanels,
    toggleLeftPanel,
    toggleRightPanel,
  } = useResizablePanel()
  const { tokenUsage, resetUsage } = useTokenUsage()

  const handleSelectSidebarTab = (tab: ActivityBarTab) => {
    if (!showLeft) {
      toggleLeftPanel()
      setActiveSidebarTab(tab)
    } else if (activeSidebarTab === tab) {
      toggleLeftPanel()
    } else {
      setActiveSidebarTab(tab)
    }
  }

  const statusLabel = AI_STATUS_LABELS[aiStatus]

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--color-ground)', color: 'var(--color-text-primary)' }}>

      {/* ── HEADER ── */}
      <header style={appStyles.header}>
        {/* Left — Logo & MenuBar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={appStyles.logo.container}>
            <div style={appStyles.logo.icon}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <rect x="1" y="3" width="12" height="2" rx="1" fill="white" opacity="0.9" />
                <rect x="1" y="6.5" width="9" height="2" rx="1" fill="white" opacity="0.7" />
                <rect x="1" y="10" width="6" height="2" rx="1" fill="white" opacity="0.5" />
              </svg>
            </div>
          </div>

          <div style={{ height: '16px', width: '1px', backgroundColor: 'var(--color-border)' }} />

          <MenuBar
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenLibraryManager={() => setLibraryModalOpen(true)}
            onNewFile={handleNewFile}
            onResetWorkspace={resetPipeline}
            onToggleLeftPanel={toggleLeftPanel}
            onToggleRightPanel={toggleRightPanel}
            onResetPanels={resetPanels}
            onToggleTokenBadge={() => setShowTokenBadge((v) => !v)}
            isLeftPanelVisible={showLeft}
            isRightPanelVisible={showRight}
            isTokenBadgeVisible={showTokenBadge}
          />
        </div>

        {/* Right — status */}
        <div style={appStyles.logo.container}>
          {/* Token Usage Badge */}

          {/* Token Usage Badge */}
          {showTokenBadge && <TokenBadge usage={tokenUsage} onReset={resetUsage} />}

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
        </div>
      </header>

      {/* ── BODY: 3-KOLOM RESIZABLE WITH VSCODE-STYLE SIDEBAR ── */}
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
        {/* ── VSCODE ACTIVITY BAR ── */}
        <ActivityBar
          activeTab={activeSidebarTab}
          isLeftOpen={showLeft}
          isRightOpen={showRight}
          onSelectTab={handleSelectSidebarTab}
          onToggleRight={toggleRightPanel}
          onOpenLibraryManager={() => setLibraryModalOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          plannedStepsCount={plannedSteps.length}
          hasDataset={Boolean(datasetProfile)}
        />

        {/* ── PRIMARY SIDEBAR (LEFT PANEL) ── */}
        {showLeft && (
          <>
            <div
              style={{
                width: `${leftW}px`,
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                backgroundColor: 'var(--color-surface)',
                overflow: 'hidden',
              }}
            >
              <SidebarHeader
                activeTab={activeSidebarTab}
                onNewFile={handleNewFile}
                onToggleLeftPanel={toggleLeftPanel}
              />

              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}
              >
                {activeSidebarTab === 'files' && (
                  <FilesView onSelectPreviewTab={() => handleSelectSidebarTab('preview')} />
                )}

                {activeSidebarTab === 'pipeline' && <PipelineOutline />}

                {activeSidebarTab === 'preview' && (
                  <DataPreviewView onSelectFilesTab={() => handleSelectSidebarTab('files')} />
                )}

                {activeSidebarTab === 'graphic' && <GraphicView />}
              </div>
            </div>

            {/* ── DIVIDER LEFT ── */}
            <div
              style={{ ...appStyles.divider.base, ...appStyles.divider.left }}
              onMouseDown={onDividerMouseDown('left')}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--color-primary) 40%, transparent)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent'
              }}
            />
          </>
        )}

        {/* ── CENTER PANEL — Pipeline ── */}
        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
          height: '100%',
          overflow: 'hidden',
        }}>
          {datasetProfile && (
            <PipelineToolbar
              displaySteps={displaySteps}
              onOpenFullEdit={() => setIsFullEditMode(true)}
            />
          )}

          <div style={{
            flex: 1,
            overflowY: 'auto',
            padding: '20px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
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
                    <rect x="3" y="5" width="16" height="3" rx="1.5" fill="var(--color-text-tertiary)" opacity="0.35" />
                    <rect x="3" y="10" width="12" height="3" rx="1.5" fill="var(--color-text-tertiary)" opacity="0.5" />
                    <rect x="3" y="15" width="8" height="3" rx="1.5" fill="var(--color-text-tertiary)" opacity="0.7" />
                  </svg>
                </div>
                <p style={{ fontSize: '14px', fontWeight: 500, color: 'var(--color-text-secondary)', margin: '0 0 6px' }}>
                  Belum ada dataset
                </p>
                <p style={{ fontSize: '13px', margin: 0, lineHeight: 1.6 }}>
                  Upload file CSV di panel kiri<br />untuk memulai analisis pipeline
                </p>
              </div>
            ) : isFullEditMode ? (
              <FullEditorView
                plannedSteps={displaySteps}
                onClose={() => setIsFullEditMode(false)}
              />
            ) : (
              <>
              {/* Konfigurasi */}
              <section>
                <h2 style={LABEL_STYLE}>Konfigurasi</h2>
                <div style={{
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '12px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                  minWidth: 0,
                  overflow: 'hidden',
                }}>
                  {/* Banner Petunjuk */}
                  <div style={{
                    backgroundColor: 'var(--color-ground)',
                    border: '1px solid var(--color-border)',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                  }}>
                    <IoBulbSharp style={{ fontSize: '18px', color: '#eab308', flexShrink: 0, marginTop: '1px' }} />
                    <p style={{
                      margin: 0,
                      fontSize: '12px',
                      color: 'var(--color-text-secondary)',
                      lineHeight: 1.55,
                    }}>
                      <strong>Petunjuk:</strong> Jelaskan kondisi dataset atau tujuan yang ingin Anda capai (contoh: <em>"Prediksi pelanggan yang akan churn"</em> atau <em>"Kelompokkan pembeli berdasarkan pola transaksi"</em>). AI akan otomatis menganalisis tujuan, menentukan kolom target, dan merekomendasikan model.
                    </p>
                  </div>

                  {/* Input Chat Field Tujuan Analisis */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
                    <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                      Tujuan & Kondisi Dataset
                    </label>
                    <div style={{ display: 'flex', gap: '6px', minWidth: 0 }}>
                      <input
                        type="text"
                        value={objectiveInput}
                        onChange={e => setObjectiveInput(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleObjectiveSubmit(objectiveInput) }}
                        placeholder="Ketik tujuan analisis atau kondisi dataset di sini..."
                        disabled={isInterpretingObjective}
                        style={{
                          flex: '1 1 auto',
                          minWidth: 0,
                          fontSize: '13px',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          border: '1px solid var(--color-border)',
                          backgroundColor: 'var(--color-ground)',
                          color: 'var(--color-text-primary)',
                          fontFamily: 'inherit',
                          outline: 'none',
                        }}
                      />
                      <button
                        onClick={() => handleObjectiveSubmit(objectiveInput)}
                        disabled={isInterpretingObjective || !objectiveInput.trim()}
                        style={{
                          flexShrink: 0,
                          padding: '8px 16px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: 'var(--color-primary)',
                          color: '#fff',
                          fontSize: '13px',
                          fontWeight: 500,
                          cursor: (isInterpretingObjective || !objectiveInput.trim()) ? 'not-allowed' : 'pointer',
                          opacity: (isInterpretingObjective || !objectiveInput.trim()) ? 0.6 : 1,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        {isInterpretingObjective ? 'Proses...' : 'Kirim'}
                      </button>
                    </div>

                    {/* Explanation & Info Metadata */}
                    {objectiveExplanation && (
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', marginTop: '6px' }}>
                        <IoBulbSharp style={{ fontSize: '14px', color: '#eab308', flexShrink: 0, marginTop: '2px' }} />
                        <p style={{ fontSize: '12px', color: 'var(--color-primary-text)', margin: 0, fontStyle: 'italic', lineHeight: 1.4 }}>
                          {objectiveExplanation}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Status AI Detection Badges */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', paddingTop: '4px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>Tipe Masalah:</span>
                      <span style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        color: (objectiveExplanation && datasetProfile.problem_type) ? 'var(--color-primary-text)' : 'var(--color-text-secondary)',
                        backgroundColor: (objectiveExplanation && datasetProfile.problem_type) ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
                        border: (objectiveExplanation && datasetProfile.problem_type) ? 'none' : '1px solid var(--color-border)',
                        padding: '2px 8px',
                        borderRadius: '9999px',
                      }}>
                        {(objectiveExplanation && datasetProfile.problem_type)
                          ? datasetProfile.problem_type.charAt(0).toUpperCase() + datasetProfile.problem_type.slice(1)
                          : 'Belum Ditentukan'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>Target AI:</span>
                      <span style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        color: objectiveExplanation ? 'var(--color-success)' : 'var(--color-text-secondary)',
                        backgroundColor: objectiveExplanation ? 'var(--color-success-subtle)' : 'var(--color-surface)',
                        border: objectiveExplanation ? 'none' : '1px solid var(--color-border)',
                        padding: '2px 8px',
                        borderRadius: '9999px',
                      }}>
                        {objectiveExplanation
                          ? (goalMode === 'whole_data' || datasetProfile?.problem_type === 'clustering'
                            ? 'Tanpa Target (Unsupervised)'
                            : targetColumns.length > 0
                              ? targetColumns.join(', ')
                              : targetColumn ?? 'Belum Ditentukan')
                          : 'Belum Ditentukan'}
                      </span>
                    </div>
                  </div>

                  {/* Plan Mode / Algorithm Selection */}
                  <PlanModeSelector />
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
        </div>

        {/* ── RIGHT PANEL — AI Chat ── */}
        {showRight && (
          <>
            {/* ── DIVIDER RIGHT ── */}
            <div
              style={{ ...appStyles.divider.base, ...appStyles.divider.right }}
              onMouseDown={onDividerMouseDown('right')}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--color-primary) 40%, transparent)' }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent' }}
            />

            <div style={{ width: `${rightW}px`, flexShrink: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              <ChatPanel />
            </div>
          </>
        )}
      </div>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={initConnectionStatus}
      />

      <LibraryManagerModal
        isOpen={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
      />

      <PromptPatchReviewModal />

      <ObjectiveChangeConfirmModal
        isOpen={isObjectiveConfirmOpen}
        onClose={() => {
          setIsObjectiveConfirmOpen(false)
          setPendingNewObjective(null)
        }}
        onConfirmReset={handleConfirmResetObjective}
        newObjective={pendingNewObjective || ''}
      />
    </div>
  )
}
