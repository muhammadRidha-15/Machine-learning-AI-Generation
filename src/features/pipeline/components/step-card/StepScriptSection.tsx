import { FileCode, Edit3, Check, X, Play, ChevronDown, ChevronUp } from 'lucide-react'
import { PythonEditor } from '../../../../components/PythonEditor'
import { stripTryExceptWrapper } from './formatters'

interface StepScriptSectionProps {
  script: string | null
  stepName: string
  scriptVisible: boolean
  editMode: boolean
  editedScript: string
  running: boolean
  onToggleScript: () => void
  onStartEdit: () => void
  onApplyEdit: () => void
  onCancelEdit: () => void
  onScriptChange: (newCode: string) => void
  onRerun: () => void
}

export function StepScriptSection({
  script,
  scriptVisible,
  editMode,
  editedScript,
  running,
  onToggleScript,
  onStartEdit,
  onApplyEdit,
  onCancelEdit,
  onScriptChange,
  onRerun,
}: StepScriptSectionProps) {
  if (!script) return null

  return (
    <div style={{ borderBottom: '1px solid var(--color-border)' }}>
      <div
        style={{
          padding: '10px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: editMode ? 'default' : 'pointer',
        }}
        onClick={() => !editMode && onToggleScript()}
      >
        <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
          <FileCode size={16} />
          Generated Script
        </span>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
          {editMode ? (
            <>
              {/* Apply Button */}
              <button
                onClick={onApplyEdit}
                style={{
                  fontSize: '12px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: 'var(--color-success)',
                  color: 'white',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'all 150ms ease-out',
                }}
                onMouseEnter={(e) => e.currentTarget.style.opacity = '0.9'}
                onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
              >
                <Check size={14} />
                Apply
              </button>
              
              {/* Cancel Button */}
              <button
                onClick={onCancelEdit}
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
                  transition: 'all 150ms ease-out',
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--color-surface)'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
              >
                <X size={14} />
                Cancel
              </button>
            </>
          ) : (
            <>
              {/* Edit Button */}
              <button
                onClick={onStartEdit}
                style={{
                  fontSize: '12px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'transparent',
                  color: 'var(--color-accent)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'all 150ms ease-out',
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'var(--color-surface)'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
              >
                <Edit3 size={14} />
                Edit
              </button>
              
              {/* Run Button */}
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
                  onMouseEnter={(e) => e.currentTarget.style.opacity = '0.9'}
                  onMouseLeave={(e) => e.currentTarget.style.opacity = '1'}
                >
                  <Play size={14} />
                  Run
                </button>
              )}
              
              {/* Collapse Icon */}
              <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
                {scriptVisible ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </span>
            </>
          )}
        </div>
      </div>

      {scriptVisible && (
        <div style={{ padding: '12px 20px' }}>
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
