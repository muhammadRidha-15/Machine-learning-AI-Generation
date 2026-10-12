import { useState } from 'react'
import { LuTable, LuChevronDown, LuChevronUp, LuFileSpreadsheet } from 'react-icons/lu'
import type { DatasetProfile } from '../../../../types'

interface StepDataPreviewProps {
  sampleData: Record<string, unknown>[]
  secondaryProfiles?: Record<string, DatasetProfile>
  visible: boolean
  onToggle: () => void
}

export function StepDataPreview({
  sampleData,
  secondaryProfiles,
  visible,
  onToggle,
}: StepDataPreviewProps) {
  const [selectedDf, setSelectedDf] = useState<string>('df')

  if (sampleData.length === 0 && (!secondaryProfiles || Object.keys(secondaryProfiles).length === 0)) {
    return null
  }

  const activeSampleData =
    selectedDf === 'df'
      ? sampleData
      : secondaryProfiles?.[selectedDf]?.sample ?? []

  const activeColumns = activeSampleData.length > 0 ? Object.keys(activeSampleData[0]) : []

  const hasSecondary = secondaryProfiles && Object.keys(secondaryProfiles).length > 0

  return (
    <div style={{ borderBottom: '1px solid var(--color-border)' }}>
      <div
        style={{
          padding: '10px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          cursor: 'pointer',
          backgroundColor: 'var(--color-surface-raised)',
        }}
        onClick={onToggle}
      >
        <span style={{ fontSize: '14px', color: 'var(--color-text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
          <LuTable size={16} />
          Preview Data (5 baris) {hasSecondary && <span style={{ fontSize: '12px', color: 'var(--color-primary)', fontWeight: 600 }}>• Multi-DataFrame</span>}
          {!visible && (
            <span style={{
              fontSize: '10px',
              padding: '2px 6px',
              borderRadius: 'var(--radius-xs)',
              backgroundColor: 'var(--color-success)',
              color: 'white',
              fontWeight: 600,
            }}>
              Saved
            </span>
          )}
        </span>
        <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
          {visible ? <LuChevronUp size={16} /> : <LuChevronDown size={16} />}
        </span>
      </div>

      {visible && (
        <div style={{ padding: '12px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {/* DataFrame Tabs if secondary dataframes exist */}
          {hasSecondary && (
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedDf('df') }}
                style={{
                  padding: '4px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${selectedDf === 'df' ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  backgroundColor: selectedDf === 'df' ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
                  color: selectedDf === 'df' ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                  fontSize: '12px',
                  fontWeight: 600,
                  fontFamily: 'monospace',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <LuFileSpreadsheet size={13} />
                df (Utama)
              </button>

              {Object.entries(secondaryProfiles).map(([varName, prof]) => (
                <button
                  key={varName}
                  onClick={(e) => { e.stopPropagation(); setSelectedDf(varName) }}
                  style={{
                    padding: '4px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: `1px solid ${selectedDf === varName ? 'var(--color-primary)' : 'var(--color-border)'}`,
                    backgroundColor: selectedDf === varName ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
                    color: selectedDf === varName ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                    fontSize: '12px',
                    fontWeight: 600,
                    fontFamily: 'monospace',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <LuFileSpreadsheet size={13} />
                  {varName} ({prof.shape[0]} × {prof.shape[1]})
                </button>
              ))}
            </div>
          )}

          {/* Table Preview */}
          <div style={{ overflowX: 'auto', maxHeight: '200px' }}>
            {activeColumns.length === 0 ? (
              <p style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', margin: 0 }}>
                Dataframe <code style={{ color: 'var(--color-primary)' }}>{selectedDf}</code> belum memuat baris sampel.
              </p>
            ) : (
              <table style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '12px',
                fontFamily: 'GeistMono Variable, monospace',
                textAlign: 'left',
              }}>
                <thead>
                  <tr>
                    {activeColumns.map((col) => (
                      <th key={col} style={{
                        padding: '6px 10px',
                        borderBottom: '1px solid var(--color-border)',
                        color: 'var(--color-text-secondary)',
                        whiteSpace: 'nowrap',
                      }}>
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeSampleData.slice(0, 5).map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {activeColumns.map((col) => (
                        <td key={col} style={{
                          padding: '6px 10px',
                          borderBottom: '1px solid var(--color-border)',
                          color: 'var(--color-text-primary)',
                          whiteSpace: 'nowrap',
                        }}>
                          {String(row[col] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  )
}