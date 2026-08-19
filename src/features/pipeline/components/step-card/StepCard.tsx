import { useState, useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { usePipelineStore } from '../../../../stores/pipeline'
import type { PlannedStep, StepResult, RegenerateResult } from '../../../../types'
import { STEP_TECHNIQUES } from '../../../../types'
import { cleanTechniqueName, stripTryExceptWrapper } from './formatters'
import { StepCardHeader } from './StepCardHeader'
import { StepTechniqueSelector } from './StepTechniqueSelector'
import { StepParameterPanel } from './StepParameterPanel'
import { StepExplanation } from './StepExplanation'
import { StepScriptSection } from './StepScriptSection'
import { StepResultSection } from './StepResultSection'
import { StepDataPreview } from './StepDataPreview'
import { StepActionBar } from './StepActionBar'
import { StepCascadeDialog } from './StepCascadeDialog'
import { StepCardSkeleton } from './StepCardSkeleton'

interface StepCardProps {
  step: PlannedStep
  locked?: boolean
  fullEditMode?: boolean
  fullEditScript?: string
  onFullEditScriptChange?: (stepId: string, script: string) => void
}

export function StepCard({
  step,
  locked = false,
  fullEditMode = false,
  fullEditScript = '',
  onFullEditScriptChange,
}: StepCardProps) {
  const [script, setScript] = useState<string | null>(step.generated_script ?? null)
  const [result, setResult] = useState<StepResult | null>(step.execution_result ?? null)
  const [scriptVisible, setScriptVisible] = useState(false)
  const [previewVisible, setPreviewVisible] = useState(false)
  const [explanationVisible, setExplanationVisible] = useState(true)
  const editedScript = fullEditScript
  const [decided, setDecided] = useState(Boolean(step.user_decision))
  const [running, setRunning] = useState(step.status === 'running')
  const [showCascadeDialog, setShowCascadeDialog] = useState(false)

  const baseTechniques = (STEP_TECHNIQUES[step.step_type as keyof typeof STEP_TECHNIQUES] as readonly string[]) ?? []
  const rawRecommended = step.recommended_technique ? cleanTechniqueName(step.recommended_technique) : ''

  const techniques = (() => {
    const list = baseTechniques.map((t) => cleanTechniqueName(t))
    if (rawRecommended) {
      const exists = list.some((t) => t.toLowerCase() === rawRecommended.toLowerCase())
      if (!exists) {
        return [rawRecommended, ...list]
      }
    }
    return list.length > 0 ? list : (rawRecommended ? [rawRecommended] : [])
  })()

  const initialTech = (() => {
    if (rawRecommended) {
      const matched = techniques.find((t) => t.toLowerCase() === rawRecommended.toLowerCase())
      return matched ?? rawRecommended
    }
    return techniques[0] ?? ''
  })()

  const [appliedTechnique, setAppliedTechnique] = useState<string>(initialTech)
  const [selectedTechnique, setSelectedTechnique] = useState<string>(initialTech)
  const [pendingTechnique, setPendingTechnique] = useState<string | null>(null)
  const [isRegenerating, setIsRegenerating] = useState(false)
  const [parameters, setParameters] = useState(step.parameters ?? result?.parameters ?? [])
  const [isSingleEditing, setIsSingleEditing] = useState(false)
  const [singleScript, setSingleScript] = useState('')

  const { approveStep, skipStep, runStep, isLoading, regenerateStep, saveStepScript, rerunStepAndCascade, analyzeCustomStep } = usePipelineStore()

  useEffect(() => {
    setScript(step.generated_script ?? null)
    setResult(step.execution_result ?? null)
    setDecided(Boolean(step.user_decision))
    setRunning(step.status === 'running')
    if (fullEditMode) {
      setScriptVisible(true)
    }

    if (step.parameters && step.parameters.length > 0) {
      setParameters(step.parameters)
    } else if (step.execution_result?.parameters && step.execution_result.parameters.length > 0) {
      setParameters(step.execution_result.parameters)
    }
  }, [step.id, step.generated_script, step.execution_result, step.user_decision, step.status, step.parameters, fullEditMode])

  useEffect(() => {
    setAppliedTechnique(initialTech)
    setSelectedTechnique(initialTech)
  }, [step.id])

  useEffect(() => {
    const unlisten = listen<{ step_id: string; script: string; parameters?: any }>('step:script_ready', (event) => {
      if (event.payload.step_id === step.id) {
        setScript(event.payload.script)
        setScriptVisible(true)
        if (event.payload.parameters) {
          setParameters(event.payload.parameters)
        }
      }
    })
    return () => { unlisten.then(f => f()) }
  }, [step.id])

  useEffect(() => {
    const unlisten = listen<RegenerateResult>('step:regenerated', (event) => {
      if (event.payload.step_id === step.id) {
        setScript(event.payload.script)
        setScriptVisible(true)
        setResult(null)
        setDecided(false)
        if (event.payload.parameters) {
          setParameters(event.payload.parameters)
        }
      }
    })
    return () => { unlisten.then(f => f()) }
  }, [step.id])

  async function handleRun() {
    if (locked) return
    if (step.step_type === 'custom') {
      await analyzeCustomStep(step.id, step.step_name, script || editedScript || '', step.reason)
      return
    }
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


  async function handleRerun() {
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

  async function handleDownloadDataset() {
    try {
      const dest = await save({
        defaultPath: `dataset_${step.step_type}.csv`,
        filters: [{ name: 'CSV File', extensions: ['csv'] }]
      })
      if (!dest) return

      if (result?.output_csv_path) {
        await invoke('cmd_export_file', { destPath: dest, sourcePath: result.output_csv_path, content: null })
      } else {
        await invoke('cmd_export_dataset_from_session', { destPath: dest })
      }
    } catch (e) {
      console.error('Failed to export dataset:', e)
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
    ? null  // Locked shows icon only
    : {
        success: 'Berhasil',
        failed: 'Gagal',
        running: 'Berjalan...',
        pending: 'Menunggu',
        skipped: 'Dilewati',
      }[currentStatus] || 'Menunggu'

  const sampleData = result?.new_profile?.sample ?? []
  const explanationText = result?.explanation || step.reason || null

  if (isRegenerating) {
    return <StepCardSkeleton stepName={step.step_name} techniqueName={pendingTechnique || selectedTechnique} />
  }

  return (
    <div style={{
      backgroundColor: 'var(--color-surface)',
      border: result?.success === false ? '2px solid var(--color-error)' : `1px solid ${result?.success ? 'var(--color-primary)' : 'var(--color-border)'}`,
      borderRadius: '12px',
      overflow: 'hidden',
      opacity: locked ? 0.5 : 1,
      cursor: locked ? 'not-allowed' : 'default',
    }}>
      <StepCardHeader
        step={step}
        locked={locked}
        statusColor={statusColor}
        statusLabel={statusLabel}
        isSuccess={result?.success === true}
      />

      {!locked && (
        <StepTechniqueSelector
          techniques={techniques}
          selectedTechnique={selectedTechnique}
          appliedTechnique={appliedTechnique}
          pendingTechnique={pendingTechnique}
          recommendedTechnique={step.recommended_technique}
          techniqueReason={step.technique_reason}
          isRegenerating={isRegenerating}
          onSelectTechnique={setSelectedTechnique}
          onRequestChange={() => setPendingTechnique(selectedTechnique)}
          onConfirmChange={async () => {
            if (!pendingTechnique || isRegenerating) return
            setIsRegenerating(true)
            try {
              const regResult = await regenerateStep(step.id, step.step_type, pendingTechnique)
              if (regResult?.parameters) {
                setParameters(regResult.parameters)
              }
              setAppliedTechnique(pendingTechnique)
              setSelectedTechnique(pendingTechnique)
              setPendingTechnique(null)
            } finally {
              setIsRegenerating(false)
            }
          }}
          onCancelChange={() => setPendingTechnique(null)}
        />
      )}

      {!locked && parameters.length > 0 && (
        <StepParameterPanel
          parameters={parameters}
          onApplyParameters={async (updatedParams) => {
            const regResult = await regenerateStep(step.id, step.step_type, appliedTechnique || selectedTechnique, updatedParams)
            if (regResult?.parameters && regResult.parameters.length > 0) {
              setParameters(regResult.parameters)
            } else {
              setParameters((prevParams) =>
                prevParams.map((p) =>
                  updatedParams[p.key] !== undefined
                    ? { ...p, value: updatedParams[p.key] as string | number | boolean }
                    : p
                )
              )
            }
          }}
          disabled={running || isLoading}
        />
      )}

      {!locked && (
        <StepExplanation
          explanationText={explanationText}
          visible={explanationVisible}
          onToggle={() => setExplanationVisible(v => !v)}
        />
      )}

      {!locked && (
        <StepScriptSection
          script={script}
          stepName={step.step_name}
          scriptVisible={scriptVisible}
          editMode={fullEditMode || isSingleEditing}
          isSingleEditing={isSingleEditing}
          editedScript={fullEditMode ? fullEditScript : singleScript}
          running={running}
          onToggleScript={() => setScriptVisible(v => !v)}
          onStartSingleEdit={() => {
            setIsSingleEditing(true)
            setScriptVisible(true)
            setSingleScript(stripTryExceptWrapper(script ?? ''))
          }}
          onApplySingleEdit={async () => {
            await saveStepScript(step.id, singleScript)
            setScript(singleScript)
            setIsSingleEditing(false)
          }}
          onCancelSingleEdit={() => {
            setIsSingleEditing(false)
          }}
          onScriptChange={(newCode) => {
            if (fullEditMode) {
              onFullEditScriptChange?.(step.id, newCode)
            } else {
              setSingleScript(newCode)
            }
          }}
          onRerun={handleRerun}
        />
      )}

      {!locked && <StepResultSection result={result} />}

      {!locked && (
        <StepDataPreview
          sampleData={sampleData}
          visible={previewVisible}
          onToggle={() => setPreviewVisible(v => !v)}
        />
      )}

      {!locked && (
        <StepActionBar
          script={script}
          result={result}
          decided={decided}
          running={running}
          isLoading={isLoading}
          onDownloadDataset={handleDownloadDataset}
          onRequestCascade={() => setShowCascadeDialog(true)}
          fullEditMode={fullEditMode}
          onRunStep={handleRun}
          onSkipStep={handleSkip}
          onApproveStep={handleApprove}
        />
      )}

      <StepCascadeDialog
        stepName={step.step_name}
        open={showCascadeDialog}
        onClose={() => setShowCascadeDialog(false)}
        onConfirm={async () => {
          setShowCascadeDialog(false)
          await rerunStepAndCascade(step.id)
        }}
      />
    </div>
  )
}
