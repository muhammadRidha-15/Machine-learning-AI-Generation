import { LuCircleCheck, LuChevronDown, LuChevronUp } from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'
import type { ObjectiveSpec } from '../../interview.types'

interface ObjectiveSpecHeaderProps {
  spec: ObjectiveSpec
  currentDisplayAlgo: string
  showAlgoExpand?: boolean
  isAlgoExpanded?: boolean
  onToggleAlgoExpand?: () => void
}

export function ObjectiveSpecHeader({
  spec,
  currentDisplayAlgo,
  showAlgoExpand = true,
  isAlgoExpanded = false,
  onToggleAlgoExpand,
}: ObjectiveSpecHeaderProps) {
  return (
    <>
      {/* Title Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LuCircleCheck style={{ width: '20px', height: '20px', color: 'var(--color-primary)' }} />
          <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            Spesifikasi Proyek Machine Learning
          </h3>
        </div>
        <span
          style={{
            fontSize: '11px',
            fontWeight: 600,
            padding: '2px 10px',
            borderRadius: '9999px',
            backgroundColor: 'var(--color-primary-subtle)',
            color: 'var(--color-primary-text)',
            border: '1px solid color-mix(in srgb, var(--color-primary) 30%, transparent)',
          }}
        >
          Siap Direview
        </span>
      </div>

      {/* Grid Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
        {/* Tujuan Analisis */}
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: '8px',
            padding: '10px 12px',
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'block', marginBottom: '2px' }}>
            Tujuan Analisis
          </span>
          <p style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-primary)', margin: 0 }}>
            {spec.objective_text}
          </p>
        </div>

        {/* Tipe Masalah ML */}
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: '8px',
            padding: '10px 12px',
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'block', marginBottom: '2px' }}>
            Tipe Masalah ML
          </span>
          <p
            style={{
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--color-primary-text)',
              margin: 0,
              textTransform: 'uppercase',
            }}
          >
            {spec.problem_type}
          </p>
        </div>

        {/* Kolom Target */}
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: '8px',
            padding: '10px 12px',
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'block', marginBottom: '2px' }}>
            Kolom Target
          </span>
          <p style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-primary)', margin: 0, fontFamily: 'monospace' }}>
            {spec.target_column || '(Tanpa Target)'}
          </p>
        </div>

        {/* Algoritma Model Terpilih */}
        <div
          onClick={showAlgoExpand ? onToggleAlgoExpand : undefined}
          style={{
            backgroundColor: 'var(--color-surface)',
            border: showAlgoExpand && isAlgoExpanded ? '1px solid var(--color-primary)' : '1px solid var(--color-border-subtle)',
            borderRadius: '8px',
            padding: '10px 12px',
            cursor: showAlgoExpand ? 'pointer' : 'default',
            transition: 'border-color 150ms ease-out, background-color 150ms ease-out',
            userSelect: showAlgoExpand ? 'none' : 'auto',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', display: 'block', marginBottom: '2px' }}>
              Algoritma Terpilih
            </span>
            {showAlgoExpand && (
              <div
                style={{
                  color: 'var(--color-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11px',
                  fontWeight: 600,
                }}
              >
                {isAlgoExpanded ? <LuChevronUp size={16} /> : <LuChevronDown size={16} />}
              </div>
            )}
          </div>
          <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            {currentDisplayAlgo}
          </p>
        </div>

        {/* Target Label Transform (Binarisasi jika ada) */}
        {spec.target_label_transform && (
          <div
            style={{
              gridColumn: '1 / -1',
              backgroundColor: 'var(--color-primary-subtle)',
              border: '1px solid var(--color-primary)',
              borderRadius: '8px',
              padding: '10px 12px',
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--color-primary-text)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                marginBottom: '2px',
              }}
            >
              <IoBulbSharp style={{ fontSize: '14px', color: '#eab308' }} />
              Transformasi Label Target (Binarisasi Wajib Feature Engineering)
            </span>
            <p style={{ fontSize: '12px', color: 'var(--color-text-primary)', margin: 0, fontFamily: 'monospace' }}>
              {spec.target_label_transform.column} {spec.target_label_transform.operator}{' '}
              {spec.target_label_transform.threshold} &rarr; &#39;{spec.target_label_transform.label_true}&#39; vs &#39;{spec.target_label_transform.label_false}&#39;
            </p>
          </div>
        )}
      </div>
    </>
  )
}
