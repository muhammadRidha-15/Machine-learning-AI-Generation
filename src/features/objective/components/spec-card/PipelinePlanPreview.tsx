import { LuLoaderCircle, LuSparkles, LuRotateCcw, LuWorkflow } from 'react-icons/lu'
import type { PlannedStep } from '../../../../types'
import {
  getStepCategoryMeta,
  extractStepColumns,
  extractStepTechnique,
  extractStepReason,
} from './formatters'

interface PipelinePlanPreviewProps {
  isPlanningPreview: boolean
  previewPlan: PlannedStep[]
  planningPreviewError: string | null
  onRetry: () => void
}

export function PipelinePlanPreview({
  isPlanningPreview,
  previewPlan,
  planningPreviewError,
  onRetry,
}: PipelinePlanPreviewProps) {
  // ── 1. Loading State ──
  if (isPlanningPreview) {
    return (
      <div
        style={{
          padding: '24px 20px',
          borderRadius: '10px',
          backgroundColor: 'var(--color-surface)',
          border: '1px dashed var(--color-primary)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          textAlign: 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LuLoaderCircle
            style={{
              width: '20px',
              height: '20px',
              color: 'var(--color-primary)',
              animation: 'spin 1s linear infinite',
            }}
          />
          <LuSparkles style={{ width: '18px', height: '18px', color: 'var(--color-accent)' }} />
        </div>
        <div>
          <h4
            style={{
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--color-text-primary)',
              margin: '0 0 4px',
            }}
          >
            Menganalisis karakteristik kolom &amp; merancang langkah pipeline...
          </h4>
          <p
            style={{
              fontSize: '12px',
              color: 'var(--color-text-secondary)',
              margin: 0,
              lineHeight: 1.4,
            }}
          >
            Menyelaraskan teknik preprocessing dan algoritma terbaik berdasarkan profil statistik dataset.
          </p>
        </div>
      </div>
    )
  }

  // ── 2. Error State ──
  if (planningPreviewError) {
    return (
      <div
        style={{
          padding: '16px',
          borderRadius: '10px',
          backgroundColor: 'var(--color-error-subtle)',
          border: '1px solid var(--color-error)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
          <div>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-error)' }}>
              Gagal Menyusun Rencana Pipeline
            </span>
            <p style={{ margin: '4px 0 0', fontSize: '11px', color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
              {planningPreviewError}
            </p>
          </div>
          <button
            onClick={onRetry}
            style={{
              padding: '6px 12px',
              fontSize: '11px',
              fontWeight: 600,
              color: 'white',
              backgroundColor: 'var(--color-error)',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
            }}
          >
            <LuRotateCcw size={13} />
            Coba Rancang Ulang
          </button>
        </div>
      </div>
    )
  }

  // ── 3. Empty State ──
  if (previewPlan.length === 0) {
    return null
  }

  // ── 4. Vertical Pipeline Flow Container ──
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '14px',
        borderRadius: '10px',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
      }}
    >
      {/* Header Pipeline Plan Preview */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LuWorkflow size={16} color="var(--color-primary)" />
          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            Rencana Alur Pipeline (Pipeline Plan Preview)
          </span>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 600,
              padding: '1px 8px',
              borderRadius: '9999px',
              backgroundColor: 'var(--color-primary-subtle)',
              color: 'var(--color-primary-text)',
            }}
          >
            {previewPlan.length} Langkah
          </span>
        </div>
        <button
          onClick={onRetry}
          title="Rancang ulang langkah pipeline dengan AI"
          style={{
            fontSize: '11px',
            color: 'var(--color-text-secondary)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 6px',
            borderRadius: '4px',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--color-primary)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'var(--color-text-secondary)'
          }}
        >
          <LuRotateCcw size={12} />
          Rancang Ulang
        </button>
      </div>

      {/* Vertical Steps List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0px' }}>
        {previewPlan.map((step, idx) => {
          const categoryMeta = getStepCategoryMeta(step.step_type, step.step_name)
          const technique = extractStepTechnique(step)
          const columnsRaw = extractStepColumns(step)
          const columnList = columnsRaw
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
          const reason = extractStepReason(step)
          const isLast = idx === previewPlan.length - 1

          return (
            <div key={step.id || `preview-step-${idx}`} style={{ display: 'flex', gap: '10px' }}>
              {/* Left: Number + Vertical Line */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: '10px' }}>
                <span
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--color-primary)',
                    color: 'white',
                    fontSize: '12px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {idx + 1}
                </span>
                {!isLast && (
                  <div
                    style={{
                      width: '2px',
                      flex: 1,
                      backgroundColor: 'var(--color-border)',
                      marginTop: '4px',
                      minHeight: '20px',
                    }}
                  />
                )}
              </div>

              {/* Right: Step Card */}
              <div
                style={{
                  flex: 1,
                  backgroundColor: 'var(--color-ground)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  marginBottom: isLast ? '0' : '8px',
                }}
              >
                {/* Step Header */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' }}>
                  <span
                    style={{
                      fontSize: '13px',
                      fontWeight: 600,
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    {step.step_name}
                  </span>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 600,
                      padding: '3px 10px',
                      borderRadius: '4px',
                      backgroundColor: categoryMeta.bgColor,
                      color: categoryMeta.color,
                      whiteSpace: 'nowrap',
                      textTransform: 'uppercase',
                      letterSpacing: '0.3px',
                    }}
                  >
                    {categoryMeta.label}
                  </span>
                </div>

                {/* Horizontal 3-column layout */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                  {/* Column 1: TEKNIK */}
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
                      Teknik
                    </div>
                    <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--color-text-primary)' }}>
                      {technique}
                    </div>
                  </div>

                  {/* Column 2: KOLOM TERLIBAT */}
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
                      Kolom Terlibat
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', maxWidth: '100%' }}>
                      {columnList.map((col, i) => (
                        <span
                          key={i}
                          style={{
                            fontSize: '11px',
                            fontWeight: 500,
                            fontFamily: 'monospace',
                            color: 'var(--color-text-secondary)',
                            backgroundColor: 'var(--color-surface)',
                            border: '1px solid var(--color-border)',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {col}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Column 3: ALASAN BERBASIS DATA */}
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
                      Alasan Berbasis Data
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)', fontStyle: 'italic', lineHeight: 1.5 }}>
                      {reason}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
