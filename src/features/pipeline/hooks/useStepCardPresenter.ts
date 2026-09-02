// filepath: src/features/pipeline/hooks/useStepCardPresenter.ts
import { useState, useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { save } from '@tauri-apps/plugin-dialog'
import { usePipelineStore } from '../../../stores/pipeline'
import type { PlannedStep, StepResult, RegenerateResult } from '../../../types'
import { STEP_TECHNIQUES } from '../../../types'
import { cleanTechniqueName, stripTryExceptWrapper } from '../components/step-card/formatters'

interface UseStepCardPresenterProps {
  step: PlannedStep
  locked?: boolean
  fullEditMode?: boolean
  fullEditScript?: string
  onFullEditScriptChange?: (stepId: string, script: string) => void
}

export function useStepCardPresenter({
  step,
  locked = false,
  fullEditMode = false,
  fullEditScript = '',
  onFullEditScriptChange,
}: UseStepCardPresenterProps) {
  const [script, setScript] = useState<string | null>(step.generated_script ?? null)
  const [result, setResult] = useState<StepResult | null>(step.execution_result ?? null)
  const [scriptVisible, setScriptVisible] = useState(step.step_type === 'load_data')
  const [previewVisible, setPreviewVisible] = useState(false)
  const [explanationVisible, setExplanationVisible] = useState(true)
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

  const regeneratingStepId = usePipelineStore((s) => s.regeneratingStepId)
  const isCurrentlyRegenerating = isRegenerating || (regeneratingStepId === step.id)

  const {
    runStep,
    isLoading,
    regenerateStep,
    saveStepScript,
    rerunStepAndCascade,
    analyzeCustomStep,
  } = usePipelineStore()

  useEffect(() => {
    setScript(step.generated_script ?? null)
    setResult(step.execution_result ?? null)
    setDecided(Boolean(step.user_decision))
    setRunning(step.status === 'running')
    if (fullEditMode || Boolean(step.generated_script)) {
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
    if (isSingleEditing && singleScript.trim()) {
      await saveStepScript(step.id, singleScript)
      setScript(singleScript)
      setIsSingleEditing(false)
    }
    if (step.step_type === 'custom') {
      const targetScript = script || (fullEditMode ? fullEditScript : singleScript) || ''
      await analyzeCustomStep(step.id, step.step_name, targetScript, step.reason)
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

  async function handleRerun() {
    if (locked) return
    if (isSingleEditing && singleScript.trim()) {
      await saveStepScript(step.id, singleScript)
      setScript(singleScript)
      setIsSingleEditing(false)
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

  async function handleDownloadDataset() {
    try {
      if (step.step_type === 'download_model') {
        const dest = await save({
          defaultPath: 'model_trained.joblib',
          filters: [
            { name: 'Joblib Model Artifact', extensions: ['joblib'] },
            { name: 'Pickle File', extensions: ['pkl'] },
            { name: 'All Files', extensions: ['*'] },
          ],
        })
        if (!dest) return

        await tauriInvoke('cmd_export_trained_model', { destinationPath: dest })

        try {
          await tauriInvoke('cmd_finalize_session', {
            userFeedback: 'positive',
            notes: 'Finalized on model export step',
          })
          const loadMemoryStats = usePipelineStore.getState().loadMemoryStats
          void loadMemoryStats()
        } catch (finalizeErr) {
          console.warn('Finalize session on download_model failed:', finalizeErr)
        }
        return
      }

      const dest = await save({
        defaultPath: `dataset_${step.step_type}.csv`,
        filters: [{ name: 'CSV File', extensions: ['csv'] }],
      })
      if (!dest) return

      if (result?.output_csv_path) {
        await tauriInvoke('cmd_export_file', { destPath: dest, sourcePath: result.output_csv_path, content: null })
      } else {
        await tauriInvoke('cmd_export_dataset_from_session', { destPath: dest })
      }
    } catch (e) {
      console.error('Failed to export dataset/model:', e)
    }
  }

  async function handleConfirmTechniqueChange() {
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
  }

  async function handleApplyParameters(updatedParams: Record<string, any>) {
    const regResult = await regenerateStep(step.id, step.step_type, appliedTechnique || selectedTechnique, undefined, updatedParams)
    if (regResult?.parameters && regResult.parameters.length > 0) {
      setParameters(regResult.parameters)
    } else {
      setParameters((prevParams) =>
        prevParams.map((p) =>
          updatedParams[p.key] !== undefined
            ? { ...p, value: updatedParams[p.key] as any }
            : p
        )
      )
    }
  }

  function handleStartSingleEdit() {
    setIsSingleEditing(true)
    setScriptVisible(true)
    setSingleScript(stripTryExceptWrapper(script ?? ''))
  }

  async function handleApplySingleEdit() {
    await saveStepScript(step.id, singleScript)
    setScript(singleScript)
    setIsSingleEditing(false)
  }

  function handleCancelSingleEdit() {
    setIsSingleEditing(false)
  }

  function handleScriptChange(newCode: string) {
    if (fullEditMode) {
      onFullEditScriptChange?.(step.id, newCode)
    } else {
      setSingleScript(newCode)
    }
  }

  async function handleConfirmCascade() {
    setShowCascadeDialog(false)
    await rerunStepAndCascade(step.id)
  }

  const currentStatus = running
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
    ? null
    : {
        success: 'Berhasil',
        failed: 'Gagal',
        running: 'Berjalan...',
        pending: 'Menunggu',
        skipped: 'Dilewati',
      }[currentStatus] || 'Menunggu'

  const sampleData = result?.new_profile?.sample ?? []
  const secondaryProfiles = result?.new_profile?.secondary_profiles
  const explanationText = result?.explanation || step.reason || null
  const editedScript = fullEditMode ? fullEditScript : singleScript

  return {
    script,
    result,
    scriptVisible,
    setScriptVisible,
    previewVisible,
    setPreviewVisible,
    explanationVisible,
    setExplanationVisible,
    decided,
    running,
    showCascadeDialog,
    setShowCascadeDialog,
    techniques,
    appliedTechnique,
    selectedTechnique,
    setSelectedTechnique,
    pendingTechnique,
    setPendingTechnique,
    isRegenerating: isCurrentlyRegenerating,
    parameters,
    isSingleEditing,
    editedScript,
    isLoading,
    statusColor,
    statusLabel,
    sampleData,
    secondaryProfiles,
    explanationText,
    handleRun,
    handleRerun,
    handleDownloadDataset,
    handleConfirmTechniqueChange,
    handleApplyParameters,
    handleStartSingleEdit,
    handleApplySingleEdit,
    handleCancelSingleEdit,
    handleScriptChange,
    handleConfirmCascade,
  }
}
