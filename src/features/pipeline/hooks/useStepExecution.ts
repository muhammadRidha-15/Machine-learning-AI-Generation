import { useState } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import type { PlannedStep, StepResult } from '../../../types'

interface UseStepExecutionProps {
  step: PlannedStep
  locked?: boolean
  script: string | null
  singleScript: string
  fullEditMode?: boolean
  fullEditScript?: string
  isSingleEditing: boolean
  setScript: (s: string | null) => void
  setResult: (r: StepResult | null) => void
  setScriptVisible: (v: boolean) => void
  setIsSingleEditing: (v: boolean) => void
}

export function useStepExecution({
  step,
  locked = false,
  script,
  singleScript,
  fullEditMode = false,
  fullEditScript = '',
  isSingleEditing,
  setScript,
  setResult,
  setScriptVisible,
  setIsSingleEditing,
}: UseStepExecutionProps) {
  const [running, setRunning] = useState(step.status === 'running')
  const [showCascadeDialog, setShowCascadeDialog] = useState(false)

  const { runStep, saveStepScript, rerunStepAndCascade, analyzeCustomStep, resetSessionKernel } = usePipelineStore()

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

  async function handleConfirmCascade() {
    setShowCascadeDialog(false)
    await rerunStepAndCascade(step.id)
  }

  async function handleResetSession() {
    if (locked) return
    setRunning(true)
    if (await resetSessionKernel()) {
      setResult(null)
    }
    setRunning(false)
  }

  return {
    running,
    setRunning,
    showCascadeDialog,
    setShowCascadeDialog,
    handleRun,
    handleRerun,
    handleResetSession,
    handleConfirmCascade,
  }
}
