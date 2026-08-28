import { useState, useMemo } from 'react'
import { save } from '@tauri-apps/plugin-dialog'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { usePipelineStore } from '../../../stores/pipeline'
import { generateLoadDataScript } from '../../../stores/pipeline/datasetSlice'
import { StepCard } from './step-card/StepCard'
import { LuPlay, LuLoaderCircle, LuPencil, LuDownload } from 'react-icons/lu'
import type { PlannedStep } from '../../../types'
import { AlgorithmWarningModal } from './AlgorithmWarningModal'
import { AlgorithmConfirmationModal } from './AlgorithmConfirmationModal'
import { AddCustomStepButton } from './step-manipulation/AddCustomStepButton'
import { InsertStepInlineButton } from './step-manipulation/InsertStepInlineButton'
import { CustomStepReviewModal } from './CustomStepReviewModal'
import { FullEditorView } from './full-edit/FullEditorView'

export function PipelinePanel() {
  const csvPath = usePipelineStore((s) => s.csvPath)
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const secondaryFiles = usePipelineStore((s) => s.secondaryFiles)
  const targetColumn = usePipelineStore((s) => s.targetColumn)
  const targetColumns = usePipelineStore((s) => s.targetColumns)
  const goalMode = usePipelineStore((s) => s.goalMode)
  const objective = usePipelineStore((s) => s.objective)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const planPipeline = usePipelineStore((s) => s.planPipeline)
  const isLoading = usePipelineStore((s) => s.isLoading)

  const [isFullEditMode, setIsFullEditMode] = useState(false)

  // Plan Mode stores
  const planMode = usePipelineStore((s) => s.planMode)
  const algorithm = usePipelineStore((s) => s.algorithm)
  const validateAlgorithm = usePipelineStore((s) => s.validateAlgorithm)
  const isValidatingAlgorithm = usePipelineStore((s) => s.isValidatingAlgorithm)
  const overrideWarning = usePipelineStore((s) => s.overrideWarning)
  const recommendation = usePipelineStore((s) => s.algorithmRecommendation)
  const setSelectedAlgorithm = usePipelineStore((s) => s.setSelectedAlgorithm)
  const isAlgorithmLocked = usePipelineStore((s) => s.isAlgorithmLocked)
  const lockAlgorithm = usePipelineStore((s) => s.lockAlgorithm)

  const [isWarningModalOpen, setIsWarningModalOpen] = useState(false)
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false)

  const handleDownloadFullScript = async () => {
    const fullCode = plannedSteps
      .map((step) => {
        const header = `# ==========================================\n# STEP: ${step.step_name}\n# ==========================================`
        const script = (step.generated_script ?? '').trim()
        return `${header}\n${script}`
      })
      .filter((s) => s.trim().length > 0)
      .join('\n\n')

    if (!fullCode) return

    try {
      const dest = await save({
        defaultPath: 'full_pipeline.py',
        filters: [{ name: 'Python Script', extensions: ['py'] }],
      })
      if (dest) {
        await tauriInvoke('cmd_export_file', { destPath: dest, sourcePath: null, content: fullCode })
      }
    } catch (e) {
      console.error('Failed to export full pipeline script:', e)
    }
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

  const hasFullPipeline = plannedSteps.some((s) => s.step_type === 'model_training')
  const displaySteps = plannedSteps.length > 0 ? plannedSteps : (initialLoadStep ? [initialLoadStep] : [])

  const effectiveTargets =
    goalMode === 'whole_data' || datasetProfile?.problem_type === 'clustering'
      ? []
      : targetColumns.length > 0
      ? targetColumns
      : targetColumn
      ? [targetColumn]
      : datasetProfile?.target_candidates ?? []

  const effectiveAlgorithm = planMode === 'auto' ? recommendation?.algorithm ?? null : algorithm
  const hasAlgorithm = Boolean(effectiveAlgorithm)
  const canStart = hasAlgorithm

  const startPipeline = () => {
    if (effectiveAlgorithm) {
      setSelectedAlgorithm(effectiveAlgorithm)
    }
    void planPipeline(effectiveTargets, objective)
  }

  const handleStart = async () => {
    if (!canStart || !effectiveAlgorithm) return

    if (planMode === 'manual') {
      const isValid = await validateAlgorithm(effectiveAlgorithm)
      if (!isValid) {
        setIsWarningModalOpen(true)
        return
      }
    }

    if (!isAlgorithmLocked) {
      setIsConfirmModalOpen(true)
      return
    }

    startPipeline()
  }

  const handleConfirmLockAndStart = () => {
    lockAlgorithm()
    setIsConfirmModalOpen(false)
    startPipeline()
  }

  const handleKeepChoice = () => {
    overrideWarning()
    setIsWarningModalOpen(false)
    if (!isAlgorithmLocked) {
      setIsConfirmModalOpen(true)
      return
    }
    startPipeline()
  }

  const handleSwitchToRecommended = () => {
    if (recommendation) {
      setSelectedAlgorithm(recommendation.algorithm)
    }
    setIsWarningModalOpen(false)
    if (!isAlgorithmLocked) {
      setIsConfirmModalOpen(true)
      return
    }
    startPipeline()
  }

  const isStepLocked = (steps: PlannedStep[], index: number) => {
    if (index === 0) return false
    const prev = steps[index - 1]
    return !prev.user_decision && !prev.generated_script && prev.status !== 'success'
  }

  if (!hasFullPipeline) {
    if (!datasetProfile || displaySteps.length === 0) return null

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {displaySteps.map((step, index) => {
          const isLocked = isStepLocked(displaySteps, index)
          const showInlineInsert = index > 0
          return (
            <div key={step.id} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {showInlineInsert && <InsertStepInlineButton targetPosition={index} />}
              <StepCard step={step} locked={isLocked} />
            </div>
          )
        })}

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px 24px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: '12px',
            textAlign: 'center',
          }}
        >
          <h3
            style={{
              fontSize: '15px',
              fontWeight: 600,
              color: 'var(--color-text-primary)',
              margin: '0 0 6px',
            }}
          >
            Pipeline Siap Dibuat
          </h3>
          <p
            style={{
              fontSize: '13px',
              color: 'var(--color-text-secondary)',
              margin: '0 0 16px',
              maxWidth: '420px',
              lineHeight: 1.5,
            }}
          >
            AI akan menganalisis dataset dan menyusun alur preprocessing yang relevan.
          </p>
          <button
            onClick={handleStart}
            disabled={!canStart || isLoading || isValidatingAlgorithm}
            style={{
              padding: '12px 28px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: canStart ? 'var(--color-primary)' : 'var(--color-border)',
              color: canStart ? 'white' : 'var(--color-text-tertiary)',
              fontSize: '14px',
              fontWeight: 500,
              cursor: canStart && !isLoading && !isValidatingAlgorithm ? 'pointer' : 'not-allowed',
              fontFamily: 'inherit',
              transition: 'all 150ms ease-out',
              opacity: isLoading || isValidatingAlgorithm ? 0.7 : 1,
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              minWidth: '160px',
            }}
          >
            {isLoading || isValidatingAlgorithm ? (
              <>
                <LuLoaderCircle size={18} className="animate-spin" />
                <span>
                  {isValidatingAlgorithm ? 'Memvalidasi Algoritma...' : 'Menyiapkan Pipeline...'}
                </span>
              </>
            ) : (
              <>
                <LuPlay size={18} />
                <span>Mulai Pipeline</span>
              </>
            )}
          </button>
          {!canStart && (
            <span style={{ fontSize: '12px', color: 'var(--color-warning)', marginTop: '8px' }}>
              Pilih algoritma model terlebih dahulu
            </span>
          )}

          <AlgorithmWarningModal
            isOpen={isWarningModalOpen}
            onClose={() => setIsWarningModalOpen(false)}
            onKeepChoice={handleKeepChoice}
            onSwitchToRecommended={handleSwitchToRecommended}
          />

          <AlgorithmConfirmationModal
            isOpen={isConfirmModalOpen}
            onClose={() => setIsConfirmModalOpen(false)}
            onConfirm={handleConfirmLockAndStart}
            algorithmName={effectiveAlgorithm || 'Algoritma ML'}
            planMode={planMode === 'auto' ? 'auto' : 'manual'}
          />
        </div>
      </div>
    )
  }

  // If Full Edit Mode is active, replace step cards view with FullEditorView
  if (isFullEditMode) {
    return (
      <FullEditorView
        plannedSteps={plannedSteps}
        onClose={() => setIsFullEditMode(false)}
      />
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '12px 16px',
          border: '1px solid var(--color-border)',
          borderRadius: '12px',
          backgroundColor: 'var(--color-surface)',
        }}
      >
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
          Pipeline Steps ({plannedSteps.length})
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {plannedSteps.some((s) => Boolean(s.generated_script)) && (
            <button
              onClick={handleDownloadFullScript}
              title="Download seluruh kode Python pipeline (.py)"
              style={{
                fontSize: '12px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-ground)',
                color: 'var(--color-text-secondary)',
                cursor: 'pointer',
                fontFamily: 'inherit',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 150ms ease-out',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-ground)')}
            >
              <LuDownload size={14} />
              <span>Download Kode (.py)</span>
            </button>
          )}

          <button
            onClick={() => setIsFullEditMode(true)}
            style={{
              fontSize: '12px',
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              backgroundColor: 'var(--color-ground)',
              color: 'var(--color-accent, #C17D3C)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 150ms ease-out',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-ground)')}
          >
            <LuPencil size={14} />
            Full Edit Pipeline
          </button>
        </div>
      </div>

      {plannedSteps.map((step, index) => {
        const isLocked = isStepLocked(plannedSteps, index)
        const showInlineInsert = index > 0
        return (
          <div key={step.id} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {showInlineInsert && <InsertStepInlineButton targetPosition={index} />}
            <StepCard
              step={step}
              locked={isLocked}
            />
          </div>
        )
      })}
      <AddCustomStepButton />
      <CustomStepReviewModal />
    </div>
  )
}
