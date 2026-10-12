import { LuCircleCheck, LuTarget, LuBrain, LuGitBranch } from 'react-icons/lu'
import type { ObjectiveSpec } from '../../interview.types'

interface ObjectiveSpecHeaderProps {
  spec: ObjectiveSpec
  currentDisplayAlgo: string
}

export function ObjectiveSpecHeader({ spec, currentDisplayAlgo }: ObjectiveSpecHeaderProps) {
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
            fontSize: '12px',
            fontWeight: 600,
            padding: '2px 10px',
            borderRadius: 'var(--radius-full)',
            backgroundColor: 'var(--color-primary-subtle)',
            color: 'var(--color-primary-text)',
            border: '1px solid color-mix(in srgb, var(--color-primary) 30%, transparent)',
          }}
        >
          Siap Direview
        </span>
      </div>

      {/* Grid Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
        {/* Tujuan Analisis */}
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
            <LuTarget size={14} style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-tertiary)' }}>
              Tujuan Analisis
            </span>
          </div>
          <p style={{ fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', margin: 0, lineHeight: 1.4 }}>
            {spec.objective_text}
          </p>
        </div>

        {/* Tipe Masalah ML */}
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
            <LuGitBranch size={14} style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-tertiary)' }}>
              Tipe Masalah ML
            </span>
          </div>
          <p
            style={{
              fontSize: '14px',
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
            borderRadius: 'var(--radius-md)',
            padding: '12px 16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
            <LuTarget size={14} style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-tertiary)' }}>
              Kolom Target
            </span>
          </div>
          <p style={{ fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)', margin: 0, fontFamily: 'monospace' }}>
            {spec.target_column || '(Tanpa Target)'}
          </p>
        </div>

        {/* Algoritma Model Terpilih */}
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '12px 16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
            <LuBrain size={14} style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-tertiary)' }}>
              Algoritma Terpilih
            </span>
          </div>
          <p style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            {currentDisplayAlgo}
          </p>
        </div>
      </div>
    </>
  )
}
