// filepath: src/features/pipeline/hooks/useStepCardPresenter.ts
import { useState, useEffect, useMemo } from 'react'
import { listen } from '@tauri-apps/api/event'
import { usePipelineStore } from '../../../stores/pipeline'
import type { PlannedStep, StepResult, RegenerateResult } from '../../../types'
import { STEP_TECHNIQUES } from '../../../types'
import { cleanTechniqueName } from '../components/step-card/formatters'
import { useStepExecution } from './useStepExecution'
import { useStepScriptEdit } from './useStepScriptEdit'
import { useStepExport } from './useStepExport'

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

  const rawRegeneratingStepIds = usePipelineStore((s) => s.regeneratingStepIds)
  const regenerateStep = usePipelineStore((s) => s.regenerateStep)
  const isLoading = usePipelineStore((s) => s.isLoading)

  const regeneratingStepIds = useMemo(() => {
    if (rawRegeneratingStepIds && typeof (rawRegeneratingStepIds as any).has === 'function') {
      return rawRegeneratingStepIds as unknown as { has: (id: string) => boolean }
    }
    return new Set(rawRegeneratingStepIds ?? [])
  }, [rawRegeneratingStepIds])

  const isParameterApplying = regeneratingStepIds.has(step.id)
  const isCurrentlyRegenerating = isRegenerating || isParameterApplying
  const isInputLocked = locked || isCurrentlyRegenerating

  const {
    isSingleEditing,
    setIsSingleEditing,
    singleScript,
    editedScript,
    handleStartSingleEdit: baseHandleStartSingleEdit,
    handleApplySingleEdit: baseHandleApplySingleEdit,
    handleCancelSingleEdit,
    handleScriptChange: baseHandleScriptChange,
  } = useStepScriptEdit({
    stepId: step.id,
    script,
    fullEditMode,
    fullEditScript,
    setScript,
    setScriptVisible,
    onFullEditScriptChange,
  })

  function handleStartSingleEdit() {
    if (isInputLocked) return
    baseHandleStartSingleEdit()
  }

  async function handleApplySingleEdit() {
    if (isInputLocked) return
    await baseHandleApplySingleEdit()
  }

  function handleScriptChange(newCode: string) {
    if (isInputLocked) return
    baseHandleScriptChange(newCode)
  }

  const {
    running,
    setRunning,
    showCascadeDialog,
    setShowCascadeDialog,
    handleRun,
    handleRerun,
    handleResetSession,
    handleConfirmCascade,
  } = useStepExecution({
    step,
    locked: isInputLocked,
    script,
    singleScript,
    fullEditMode,
    fullEditScript,
    isSingleEditing,
    setScript,
    setResult,
    setScriptVisible,
    setIsSingleEditing,
  })

  const { handleDownloadDataset } = useStepExport({ step, result })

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
  }, [step.id, step.generated_script, step.execution_result, step.user_decision, step.status, step.parameters, fullEditMode, setRunning])

  useEffect(() => {
    setAppliedTechnique(initialTech)
    setSelectedTechnique(initialTech)
  }, [step.id, initialTech])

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
    return () => {
      unlisten.then((f) => f()).catch(() => {})
    }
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
    return () => {
      unlisten.then((f) => f()).catch(() => {})
    }
  }, [step.id])

  async function handleConfirmTechniqueChange() {
    if (!pendingTechnique || isInputLocked) return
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
    if (isInputLocked) return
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
    isInputLocked,
    isParameterApplying,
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
    handleResetSession,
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
