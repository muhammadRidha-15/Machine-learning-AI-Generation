import { LuFileCode, LuPencil, LuPlay, LuChevronDown, LuChevronUp, LuCheck, LuX } from 'react-icons/lu'
import { PythonEditor } from '../../../../shared/components/PythonEditor'
import { stripTryExceptWrapper } from './formatters'

interface StepScriptSectionProps {
  script: string | null
  stepName: string
  scriptVisible: boolean
  editMode: boolean
  isSingleEditing: boolean
  editedScript: string
  running: boolean
  onToggleScript: () => void
  onStartSingleEdit: () => void
  onApplySingleEdit: () => void
  onCancelSingleEdit: () => void
  onScriptChange: (newCode: string) => void
  onRerun: () => void
}

export function StepScriptSection({
  script,
  stepName,
  scriptVisible,
  editMode,
  isSingleEditing,
  editedScript,
  running,
  onToggleScript,
  onStartSingleEdit,
  onApplySingleEdit,
  onCancelSingleEdit,
  onScriptChange,
  onRerun,
}: StepScriptSectionProps) {
  if (!script) return null

  return (
    <div
      style={{
        borderBottom: '1px solid var(--color-border)',
        transition: 'all 150ms ease-out',
      }}
    >
      <div
        style={{
          padding: '10px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: editMode ? 'default' : 'pointer',
          backgroundColor: editMode ? 'rgba(193, 125, 60, 0.05)' : 'transparent',
        }}
        onClick={() => !editMode && onToggleScript()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontSize: '13px',
              color: 'var(--color-text-secondary)',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <LuFileCode size={16} />
            Generated Script
          </span>

          {editMode && (
            <span
              style={{
                fontSize: '11px',
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: '4px',
                backgroundColor: 'rgba(193, 125, 60, 0.15)',
                color: 'var(--color-accent, #C17D3C)',
                border: '1px solid rgba(193, 125, 60, 0.3)',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <LuPencil size={11} />
              {isSingleEditing ? 'Edit Mode' : 'Full Edit'}
            </span>
          )}
        </div>

        <div
          style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
          onClick={(e) => e.stopPropagation()}
        >
          {isSingleEditing ? (
            <>
              <button
                onClick={onCancelSingleEdit}
                style={{
                  fontSize: '12px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  color: 'var(--color-text-secondary)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <LuX size={14} />
                Batal
              </button>
              <button
                onClick={onApplySingleEdit}
                style={{
                  fontSize: '12px',
                  padding: '4px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: 'var(--color-success, #22c55e)',
                  color: 'white',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontWeight: 500,
                }}
              >
                <LuCheck size={14} />
                Simpan
              </button>
            </>
          ) : editMode ? (
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>
              {stepName}
            </span>
          ) : (
            <>
              {/* Tombol Edit Per-Step */}
              <button
                onClick={onStartSingleEdit}
                title="Edit script untuk step ini"
                style={{
                  fontSize: '12px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  color: 'var(--color-accent, #C17D3C)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'all 150ms ease-out',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <LuPencil size={14} />
                Edit
              </button>

              {!running && (
                <button
                  onClick={onRerun}
                  style={{
                    fontSize: '12px',
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--color-primary)',
                    color: 'white',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    transition: 'all 150ms ease-out',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.opacity = '0.9')}
                  onMouseLeave={(e) => (e.currentTarget.style.opacity = '1')}
                >
                  <LuPlay size={14} />
                  Run
                </button>
              )}

              <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
                {scriptVisible ? <LuChevronUp size={16} /> : <LuChevronDown size={16} />}
              </span>
            </>
          )}
        </div>
      </div>

      {scriptVisible && (
        <div
          style={{
            padding: '12px 20px',
            borderTop: editMode ? '1px solid rgba(193, 125, 60, 0.3)' : 'none',
          }}
        >
          <PythonEditor
            code={editMode ? editedScript : stripTryExceptWrapper(script)}
            isEditing={editMode}
            onChange={onScriptChange}
          />
        </div>
      )}
    </div>
  )
}
