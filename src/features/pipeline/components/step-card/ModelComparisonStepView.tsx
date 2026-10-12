// filepath: src/features/pipeline/components/step-card/ModelComparisonStepView.tsx
import { LuTrophy, LuCircleCheck, LuCircleAlert, LuClock, LuActivity } from 'react-icons/lu'
import type { ModelComparisonItem } from '../../../../types'

export interface ModelComparisonStepViewProps {
  comparisons?: ModelComparisonItem[]
  bestAlgorithm?: string
}

export function ModelComparisonStepView({ comparisons, bestAlgorithm }: ModelComparisonStepViewProps) {
  if (!comparisons || comparisons.length === 0) {
    return null
  }

  return (
    <div
      style={{
        marginTop: '12px',
        padding: '12px 16px',
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LuActivity size={16} color="var(--color-primary)" />
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            Hasil Perbandingan 5-Fold Cross-Validation
          </span>
        </div>
        <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
          {comparisons.length} Kandidat Model
        </span>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '12px',
            textAlign: 'left',
          }}
        >
          <thead>
            <tr
              style={{
                borderBottom: '1px solid var(--color-border)',
                color: 'var(--color-text-secondary)',
              }}
            >
              <th style={{ padding: '8px 12px', fontWeight: 600 }}>Algoritma</th>
              <th style={{ padding: '8px 12px', fontWeight: 600 }}>Metrik CV</th>
              <th style={{ padding: '8px 12px', fontWeight: 600 }}>Skor Rata-rata (± Std)</th>
              <th style={{ padding: '8px 12px', fontWeight: 600 }}>Waktu Fit</th>
              <th style={{ padding: '8px 12px', fontWeight: 600 }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {comparisons.map((item, idx) => {
              const isWinner =
                bestAlgorithm &&
                (item.algorithm.toLowerCase() === bestAlgorithm.toLowerCase() ||
                  idx === 0)
              const isSuccess = item.status === 'success'

              return (
                <tr
                  key={item.algorithm}
                  style={{
                    borderBottom: '1px solid var(--color-border)',
                    backgroundColor: isWinner
                      ? 'rgba(61, 122, 95, 0.08)'
                      : 'transparent',
                    transition: 'background-color 0.15s ease',
                  }}
                >
                  <td style={{ padding: '8px 12px', fontWeight: isWinner ? 600 : 500, color: 'var(--color-text-primary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {isWinner && <LuTrophy size={14} color="#eab308" />}
                      <span>{item.algorithm}</span>
                    </div>
                  </td>
                  <td style={{ padding: '8px 12px', color: 'var(--color-text-secondary)', fontFamily: 'monospace' }}>
                    {item.cv_metric}
                  </td>
                  <td style={{ padding: '8px 12px', fontWeight: 600, color: isWinner ? 'var(--color-primary)' : 'var(--color-text-primary)' }}>
                    {isSuccess ? (
                      <span>
                        {(item.cv_mean * 100).toFixed(2)}%{' '}
                        <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', fontWeight: 400 }}>
                          (±{(item.cv_std * 100).toFixed(2)}%)
                        </span>
                      </span>
                    ) : (
                      <span style={{ color: 'var(--color-error, #ef4444)' }}>Gagal</span>
                    )}
                  </td>
                  <td style={{ padding: '8px 12px', color: 'var(--color-text-secondary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <LuClock size={12} />
                      <span>{item.fit_time_ms} ms</span>
                    </div>
                  </td>
                  <td style={{ padding: '8px 12px' }}>
                    {isWinner ? (
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          color: '#ffffff',
                          backgroundColor: 'var(--color-primary)',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-full)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <LuCircleCheck size={12} /> Terpilih (Best)
                      </span>
                    ) : isSuccess ? (
                      <span
                        style={{
                          fontSize: '12px',
                          color: 'var(--color-text-secondary)',
                          backgroundColor: 'var(--color-ground)',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-full)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        Dievaluasi
                      </span>
                    ) : (
                      <span
                        style={{
                          fontSize: '12px',
                          color: 'var(--color-error, #ef4444)',
                          backgroundColor: 'rgba(239, 68, 68, 0.1)',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-full)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                        title={item.error_message || 'Terjadi kesalahan saat cross-validation'}
                      >
                        <LuCircleAlert size={12} /> Error
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
