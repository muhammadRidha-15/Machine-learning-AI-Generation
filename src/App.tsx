import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { usePipelineStore } from './stores/pipeline'
import { createInitialLoadStep } from './features/pipeline/pipeline.service'
import { PipelinePanel } from './features/pipeline/components/PipelinePanel'
import { ObjectiveInterview, ObjectiveSpecCard } from './features/objective'
import { PipelineToolbar } from './features/pipeline/components/PipelineToolbar'
import { FullEditorView } from './features/pipeline/components/full-edit/FullEditorView'
import { ChatPanel } from './features/chat/components/ChatPanel'
import { SettingsModal } from './features/settings'
import { PromptPatchReviewModal } from './features/ai-memory'
import { useAIStatus, useResizablePanel, useTokenUsage } from './shared/hooks'
import { TokenBadge } from './shared/components/TokenBadge'
import { Badge, Button } from './shared/components/ui'
import {
  ActivityBar, type ActivityBarTab,
  SidebarHeader,
  FilesView,
  DataPreviewView,
  GraphicView,
  PipelineOutline,
} from './features/workspace'
import { Navbar } from './features/navbar'
import { LibraryManagerModal } from './features/library-manager'
import { DatasetAccessConsentModal } from './features/dataset-access'
import { DatasetReviewModal } from './features/dataset-access/DatasetReviewModal'
import { useProjectFileManagement } from './features/projectPersistence'
import { AI_STATUS_LABELS } from './shared/constants'
import { appStyles } from './App.styles'
import { ObjectiveChangeConfirmModal } from './features/pipeline/components/ObjectiveChangeConfirmModal'
import { ToastContainer, useNotificationTriggers } from './features/notifications'
import type { PlannedStep } from './types'
import './App.css'

export default function App() {
  useNotificationTriggers()
  const projectPersistence = useProjectFileManagement()
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const interviewPhase = usePipelineStore((s) => s.interviewPhase)
  const objectiveSpec = usePipelineStore((s) => s.objectiveSpec)
  const csvPath = usePipelineStore((s) => s.csvPath)
  const interpretObjective = usePipelineStore((s) => s.interpretObjective)
  const resetPipeline = usePipelineStore((s) => s.resetPipeline)
  const uploadCSV = usePipelineStore((s) => s.uploadCSV)
  const activePath = usePipelineStore((s) => s.activePath)
  const projectDirty = usePipelineStore((s) => s.dirty)
  const projectGeneration = usePipelineStore((s) => s.projectGeneration)
  const { needsInitialSave, isSavingInitial } = projectPersistence

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [libraryModalOpen, setLibraryModalOpen] = useState(false)
  const [pendingNewObjective, setPendingNewObjective] = useState<string | null>(null)
  const [isObjectiveConfirmOpen, setIsObjectiveConfirmOpen] = useState(false)
  const [showTokenBadge, setShowTokenBadge] = useState(true)
  const [activeSidebarTab, setActiveSidebarTab] = useState<ActivityBarTab>('files')
  const [isFullEditMode, setIsFullEditMode] = useState(false)
  const choosingCsv = useRef(false)

  const isInterviewing = Boolean(datasetProfile) && !needsInitialSave && interviewPhase === 'interview' && plannedSteps.length === 0

  const handleConfirmResetObjective = () => {
    if (pendingNewObjective) {
      void interpretObjective(pendingNewObjective)
      setPendingNewObjective(null)
    }
    setIsObjectiveConfirmOpen(false)
  }

  const initialLoadStep = useMemo<PlannedStep | null>(() => {
    if (!datasetProfile) return null
    return createInitialLoadStep(datasetProfile, csvPath)
  }, [datasetProfile, csvPath])

  const displaySteps = plannedSteps.length > 0 ? plannedSteps : (initialLoadStep ? [initialLoadStep] : [])

  const saveAfterLegacyConsent = useCallback(async () => {
    const state = usePipelineStore.getState()
    if (!state.datasetProfile || !state.datasetAccessMode) return
    await projectPersistence.requestSave()
  }, [projectPersistence.requestSave])

  const handleNewFile = async () => {
    const state = usePipelineStore.getState()
    if (choosingCsv.current || state.pendingDatasetReview || state.isLoading) return
    choosingCsv.current = true
    try {
      const selected = await open({
        filters: [{ name: 'CSV File', extensions: ['csv'] }],
        multiple: false,
      })
      if (typeof selected === 'string' && usePipelineStore.getState().projectGeneration === state.projectGeneration) {
        await uploadCSV(selected)
      }
    } catch (err) {
      console.error('Error selecting file:', err)
    } finally {
      choosingCsv.current = false
    }
  }

  // A restored project should reopen on the view that matches its contents.
  useEffect(() => {
    const steps = usePipelineStore.getState().plannedSteps
    setActiveSidebarTab(steps.length > 0 ? 'pipeline' : 'files')
    setIsFullEditMode(false)
  }, [projectGeneration])

  // Disable accidental reload via Ctrl+R / F5 / Cmd+R to prevent white screen data loss
  // and suppress default browser context menu on right click
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'F5' ||
        ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R'))
      ) {
        e.preventDefault()
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault()
        void projectPersistence.requestSave()
      }
    }
    const handleContextMenu = (e: MouseEvent) => {
      // ponytail: suppress Chromium/WebView2 context menu globally. Add custom context menu when feature requested.
      e.preventDefault()
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('contextmenu', handleContextMenu)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('contextmenu', handleContextMenu)
    }
  }, [projectPersistence.requestSave])

  // Custom hooks
  const { status: aiStatus, reconnect: handleReconnect, refresh: initConnectionStatus } = useAIStatus()
  const {
    leftW,
    rightW,
    showLeft,
    showRight,
    setShowRight,
    isDragging,
    containerRef,
    onDividerMouseDown,
    resetPanels,
    toggleLeftPanel,
    toggleRightPanel,
  } = useResizablePanel()
  useEffect(() => {
    if (objectiveSpec) setShowRight(true)
  }, [objectiveSpec, setShowRight])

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
        {/* Left — Logo & Navbar */}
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

          <Navbar
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenLibraryManager={() => setLibraryModalOpen(true)}
            onNewFile={handleNewFile}
            onOpenProject={() => { void projectPersistence.requestOpen() }}
            onSaveProject={() => { void projectPersistence.requestSave() }}
            onSaveProjectAs={() => { void projectPersistence.requestSaveAs() }}
            autoSaveEnabled={projectPersistence.autoSave.enabled}
            autoSaveStatus={projectPersistence.autoSave.runtime.status}
            onAutoSaveChange={(enabled) => { void projectPersistence.setAutoSaveEnabled(enabled) }}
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
          {activePath && (
            <div className="flex items-center gap-2" title={activePath}>
              <span className="max-w-[200px] truncate text-xs text-text-secondary">
                {activePath.split(/[/\\]/).pop()}
              </span>
              <Badge variant={projectDirty ? 'warning' : 'success'}>
                {projectDirty ? 'Belum disimpan' : 'Tersimpan'}
              </Badge>
            </div>
          )}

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
                  <FilesView
                    onSelectPreviewTab={() => handleSelectSidebarTab('preview')}
                    onOpenProject={projectPersistence.requestOpen}
                  />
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
              className="bg-transparent hover:bg-primary/40 transition-colors duration-150"
              style={{ ...appStyles.divider.base, ...appStyles.divider.left }}
              onMouseDown={onDividerMouseDown('left')}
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
          {datasetProfile && !needsInitialSave && (
            <PipelineToolbar
              displaySteps={displaySteps}
              onOpenFullEdit={() => setIsFullEditMode(true)}
            />
          )}

          <div className={isInterviewing && !isFullEditMode ? 'h-full overflow-hidden' : 'overflow-y-auto'} style={{
            flex: 1,
            minHeight: 0,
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
                  borderRadius: 'var(--radius-lg)',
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
                <p style={{ fontSize: '12px', margin: 0, lineHeight: 1.6 }}>
                  Upload file CSV di panel kiri<br />untuk memulai analisis pipeline
                </p>
              </div>
            ) : needsInitialSave ? (
              <section className="m-auto flex max-w-sm flex-col items-center gap-3 text-center">
                <h1 className="text-base font-semibold">Simpan proyek untuk melanjutkan</h1>
                <p className="text-sm text-text-secondary">Dataset kerja sudah siap. Simpan proyek sebagai file .mlflow untuk memulai Objective Interview.</p>
                <Button type="button" isLoading={isSavingInitial} onClick={() => void projectPersistence.requestSave()}>
                  {isSavingInitial ? 'Menyimpan proyek…' : 'Simpan proyek'}
                </Button>
              </section>
            ) : isFullEditMode ? (
              <FullEditorView
                plannedSteps={displaySteps}
                onClose={() => setIsFullEditMode(false)}
              />
            ) : isInterviewing ? (
              <ObjectiveInterview key={projectGeneration} />
            ) : (
              <>
                {/* Ringkasan Objective Spec Permanen */}
                {objectiveSpec && (
                  <ObjectiveSpecCard
                    spec={objectiveSpec}
                    showActions={false}
                  />
                )}
                {/* Konfigurasi & Pipeline Steps */}
                <section>
                  <PipelinePanel />
                </section>
              </>
            )}
          </div>
        </div>

        {/* ── RIGHT PANEL — AI Chat ── */}
        {showRight && !needsInitialSave && (!isInterviewing || Boolean(objectiveSpec)) && (
          <>
            {/* ── DIVIDER RIGHT ── */}
            <div
              className="bg-transparent hover:bg-primary/40 transition-colors duration-150"
              style={{ ...appStyles.divider.base, ...appStyles.divider.right }}
              onMouseDown={onDividerMouseDown('right')}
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

      {projectPersistence.dialogs}

      <LibraryManagerModal
        isOpen={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
      />

      <DatasetAccessConsentModal onConfirmed={saveAfterLegacyConsent} />
      <DatasetReviewModal />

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

      <ToastContainer />
    </div>
  )
}
