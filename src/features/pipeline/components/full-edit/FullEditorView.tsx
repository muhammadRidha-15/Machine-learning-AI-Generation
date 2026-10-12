import { useState } from 'react'
import { LuCheck, LuX, LuCircleAlert } from 'react-icons/lu'
import { PythonEditor } from '../../../../shared/components/PythonEditor'
import { usePipelineStore } from '../../../../stores/pipeline'
import type { PlannedStep } from '../../../../types'
import { stripTryExceptWrapper } from '../step-card/formatters'

interface FullEditorViewProps {
  plannedSteps: PlannedStep[]
  onClose: () => void
}

function buildFullScript(steps: PlannedStep[]): string {
  return steps
    .map((step) => {
      const header = `# ==========================================\n# STEP ID: ${step.id} | ${step.step_name}\n# ==========================================`
      const rawBody = (step.generated_script ?? '').trim()
      const body = stripTryExceptWrapper(rawBody)
      return `${header}\n${body}`
    })
    .join('\n\n')
}

export function FullEditorView({ plannedSteps, onClose }: FullEditorViewProps) {
  const saveStepScript = usePipelineStore((s) => s.saveStepScript)
  const [fullCode, setFullCode] = useState<string>(() => buildFullScript(plannedSteps))
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const handleSave = async () => {
    setErrorMessage(null)

    // Parse full code back into step scripts using step ID markers
    const stepMap: Record<string, string> = {}
    const pattern = /# ==========================================\s*\n# STEP ID: ([^\s|]+)\s*\|[^\n]*\n# ==========================================/g

    const matches = Array.from(fullCode.matchAll(pattern))

    if (matches.length === 0) {
      setErrorMessage('Format header step tidak ditemukan. Jangan hapus baris "# STEP ID: ...".')
      return
    }

    // Check if all expected steps exist
    const foundIds = new Set(matches.map((m) => m[1]))
    const missingSteps = plannedSteps.filter((s) => !foundIds.has(s.id))
    if (missingSteps.length > 0) {
      setErrorMessage(`Header untuk step "${missingSteps[0].step_name}" terhapus atau diubah ID-nya.`)
      return
    }

    // Extract code segments between markers
    for (let i = 0; i < matches.length; i++) {
      const currentMatch = matches[i]
      const stepId = currentMatch[1]
      const startIndex = currentMatch.index + currentMatch[0].length

      const nextMatch = matches[i + 1]
      const endIndex = nextMatch ? nextMatch.index : fullCode.length

      const stepScript = fullCode.slice(startIndex, endIndex).trim()
      stepMap[stepId] = stepScript
    }

    setIsSaving(true)
    try {
      await Promise.all(
        Object.entries(stepMap).map(([id, script]) => saveStepScript(id, script))
      )
      onClose()
    } catch (e) {
      setErrorMessage(`Gagal menyimpan: ${String(e)}`)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        padding: '20px',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
      }}
    >
      {/* Header bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            Full Python Pipeline Code
          </h3>
          <p style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', margin: '4px 0 0 0' }}>
            Edit seluruh kode Python pipeline sekaligus dari awal sampai akhir. Header ID step digunakan untuk memisahkannya kembali ke masing-masing step.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={onClose}
            disabled={isSaving}
            style={{
              fontSize: '14px',
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              cursor: isSaving ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <LuX size={15} />
            Batal
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving}
            style={{
              fontSize: '14px',
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: 'white',
              cursor: isSaving ? 'not-allowed' : 'pointer',
              fontWeight: 500,
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              opacity: isSaving ? 0.7 : 1,
            }}
          >
            <LuCheck size={15} />
            {isSaving ? 'Menyimpan...' : 'Simpan & Kembali'}
          </button>
        </div>
      </div>

      {errorMessage && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid var(--color-error, #ef4444)',
            color: 'var(--color-error, #ef4444)',
            fontSize: '14px',
          }}
        >
          <LuCircleAlert size={16} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Full Code Python Editor */}
      <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
        <PythonEditor
          code={fullCode}
          isEditing={true}
          onChange={(newCode) => setFullCode(newCode)}
        />
      </div>
    </div>
  )
}
