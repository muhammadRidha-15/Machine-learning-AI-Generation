import { useState } from 'react'
import { usePipelineStore } from '../../../stores/pipeline'
import { stripTryExceptWrapper } from '../components/step-card/formatters'

interface UseStepScriptEditProps {
  stepId: string
  script: string | null
  fullEditMode?: boolean
  fullEditScript?: string
  setScript: (s: string | null) => void
  setScriptVisible: (v: boolean) => void
  onFullEditScriptChange?: (stepId: string, script: string) => void
}

export function useStepScriptEdit({
  stepId,
  script,
  fullEditMode = false,
  fullEditScript = '',
  setScript,
  setScriptVisible,
  onFullEditScriptChange,
}: UseStepScriptEditProps) {
  const [isSingleEditing, setIsSingleEditing] = useState(false)
  const [singleScript, setSingleScript] = useState('')
  const saveStepScript = usePipelineStore((s) => s.saveStepScript)

  function handleStartSingleEdit() {
    setIsSingleEditing(true)
    setScriptVisible(true)
    setSingleScript(stripTryExceptWrapper(script ?? ''))
  }

  async function handleApplySingleEdit() {
    await saveStepScript(stepId, singleScript)
    setScript(singleScript)
    setIsSingleEditing(false)
  }

  function handleCancelSingleEdit() {
    setIsSingleEditing(false)
  }

  function handleScriptChange(newCode: string) {
    if (fullEditMode) {
      onFullEditScriptChange?.(stepId, newCode)
    } else {
      setSingleScript(newCode)
    }
  }

  const editedScript = fullEditMode ? fullEditScript : singleScript

  return {
    isSingleEditing,
    setIsSingleEditing,
    singleScript,
    editedScript,
    handleStartSingleEdit,
    handleApplySingleEdit,
    handleCancelSingleEdit,
    handleScriptChange,
  }
}
