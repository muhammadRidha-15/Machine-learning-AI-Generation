import { LuTable, LuChevronDown, LuChevronUp } from 'react-icons/lu'

interface StepDataPreviewProps {
  sampleData: Record<string, unknown>[]
  visible: boolean
  onToggle: () => void
}

export function StepDataPreview({
  sampleData,
  visible,
  onToggle,
}: StepDataPreviewProps) {
  if (sampleData.length === 0) return null

  const sampleColumns = Object.keys(sampleData[0])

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
        <span style={{ fontSize: '13px', color: 'var(--color-text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
          <LuTable size={16} />
          Preview Data (5 baris)
          {!visible && (
            <span style={{
              fontSize: '10px',
              padding: '2px 6px',
              borderRadius: '4px',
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
        <div style={{ overflowX: 'auto', maxHeight: '200px', padding: '12px 20px' }}>
          <table style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '11px',
            fontFamily: 'GeistMono Variable, monospace',
            textAlign: 'left',
          }}>
            <thead>
              <tr>
                {sampleColumns.map((col) => (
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
              {sampleData.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {sampleColumns.map((col) => (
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
        </div>
      )}
    </div>
  )
}
