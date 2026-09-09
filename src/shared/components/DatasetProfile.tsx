import { useState } from 'react'
import { RiExpandDiagonalLine } from 'react-icons/ri'
import type { DatasetProfile as DatasetProfileType } from '../../types'
import { usePipelineStore } from '../../stores/pipeline'
import { SidebarPlotPreview } from '../../features/training/components/SidebarPlotPreview'
import { ExpandTableModal } from './ExpandTableModal'

function MissingBar({ ratio }: { ratio: number }) {
  const pct = Math.round(ratio * 100)
  const color = pct > 50 ? 'var(--color-error)' : pct > 20 ? 'var(--color-warning)' : 'var(--color-success)'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <div style={{
        flex: 1,
        height: '6px',
        backgroundColor: 'var(--color-border)',
        borderRadius: '9999px',
        overflow: 'hidden',
      }}>
        <div style={{
          width: `${pct}%`,
          height: '100%',
          backgroundColor: color,
          borderRadius: '9999px',
          transition: 'width 400ms ease-out',
        }} />
      </div>
      <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', minWidth: '36px' }}>
        {pct}%
      </span>
    </div>
  )
}

interface DatasetProfileProps {
  profile?: DatasetProfileType | null
  varName?: string
  filePath?: string
}

export function DatasetProfile({ profile: customProfile, varName, filePath }: DatasetProfileProps) {
  const defaultProfile = usePipelineStore(s => s.datasetProfile)
  const profile = customProfile !== undefined ? customProfile : defaultProfile
  const [isExpandOpen, setIsExpandOpen] = useState(false)

  if (!profile) return null

  const missingCols = Object.entries(profile.missing_values as Record<string, number>)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Stats grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(2, 1fr)',
        gap: '8px',
      }}>
        {[
          { label: 'Baris', value: profile.shape[0].toLocaleString() },
          { label: 'Kolom', value: profile.shape[1] },
          { label: 'Numerik', value: profile.numeric_cols.length },
          { label: 'Kategorikal', value: profile.categorical_cols.length },
        ].map(stat => (
          <div key={stat.label} style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: '10px',
            padding: '12px 14px',
            textAlign: 'center',
          }}>
            <div style={{ fontSize: '20px', fontWeight: 600, color: 'var(--color-primary)', letterSpacing: '-0.02em' }}>
              {stat.value}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>
              {stat.label}
            </div>
          </div>
        ))}
      </div>

      {/* Missing values */}
      {missingCols.length > 0 && (
        <div style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '10px',
          padding: '14px 16px',
        }}>
          <h3 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)', margin: '0 0 10px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Missing Values
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
            {missingCols.map(([col, count]) => (
              <div key={col} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginBottom: '3px' }} title={col}>
                    {col}
                  </div>
                  <MissingBar ratio={(profile.missing_ratio as Record<string, number>)[col] ?? 0} />
                </div>
                <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', textAlign: 'right', flexShrink: 0 }}>
                  {count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sample data */}
      <div style={{
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: '10px',
        overflow: 'hidden',
      }}>
        <div style={{
          padding: '10px 16px',
          borderBottom: '1px solid var(--color-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <h3 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Preview Data
          </h3>
          <button
            onClick={() => setIsExpandOpen(true)}
            title="Expand Data Table"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-tertiary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '4px',
              borderRadius: '4px',
              transition: 'all 120ms ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = 'var(--color-text-primary)'
              e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = 'var(--color-text-tertiary)'
              e.currentTarget.style.backgroundColor = 'transparent'
            }}
          >
            <RiExpandDiagonalLine size={16} />
          </button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
            <thead>
              <tr>
                {profile.columns.map(col => (
                  <th key={col} style={{
                    padding: '6px 10px',
                    textAlign: 'left',
                    color: 'var(--color-text-tertiary)',
                    fontWeight: 500,
                    borderBottom: '1px solid var(--color-border)',
                    whiteSpace: 'nowrap',
                    backgroundColor: 'var(--color-surface)',
                  }}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(profile.sample as Record<string, string>[]).slice(0, 5).map((row, i) => (
                <tr key={i}>
                  {profile.columns.map(col => (
                    <td key={col} style={{
                      padding: '6px 10px',
                      color: 'var(--color-text-secondary)',
                      borderBottom: '1px solid var(--color-border-subtle)',
                      whiteSpace: 'nowrap',
                      maxWidth: '120px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}>
                      {String(row[col] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <SidebarPlotPreview />

      <ExpandTableModal
        isOpen={isExpandOpen}
        onClose={() => setIsExpandOpen(false)}
        profile={profile}
        varName={varName}
        filePath={filePath}
      />
    </div>
  )
}
