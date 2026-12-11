// filepath: src/features/workspace/components/GraphicView.tsx
import { LuActivity, LuInfo } from 'react-icons/lu'
import { FaRegChartBar } from 'react-icons/fa'
import { usePipelineStore } from '../../../stores/pipeline'
import { SidebarPlotPreview } from '../../training/components/SidebarPlotPreview'
import { normalizePlots } from '../../../shared/utils/plotUtils'
import { getRichImageSources } from '../../../shared/utils/executionOutput'

export function GraphicView() {
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)

  const hasPlots = plannedSteps.some((step) => {
    const result = step.execution_result
    if (!result || result.success === false) return false
    return normalizePlots(result.plots).length > 0 || getRichImageSources(result).length > 0
  })

  if (!datasetProfile) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px 16px',
          textAlign: 'center',
          color: 'var(--color-text-tertiary)',
        }}
      >
        <div
          style={{
            width: '44px',
            height: '44px',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: 'var(--color-surface-raised)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '12px',
          }}
        >
          <FaRegChartBar style={{ fontSize: '20px', color: 'var(--color-text-secondary)' }} />
        </div>
        <p style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-secondary)', margin: '0 0 4px 0' }}>
          Belum Ada Grafik
        </p>
        <p style={{ fontSize: '12px', margin: 0, lineHeight: 1.5 }}>
          Upload dataset dan jalankan pipeline untuk menghasilkan visualisasi & grafik evaluasi.
        </p>
      </div>
    )
  }

  const numCount = datasetProfile.numeric_cols.length
  const catCount = datasetProfile.categorical_cols.length
  const textCount = datasetProfile.text_cols?.length ?? 0
  const totalCols = datasetProfile.columns.length
  const numPct = Math.round((numCount / (totalCols || 1)) * 100)
  const catPct = Math.round((catCount / (totalCols || 1)) * 100)
  const textPct = Math.round((textCount / (totalCols || 1)) * 100)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Dynamic step plot gallery if generated */}
      {hasPlots && <SidebarPlotPreview />}

      {/* Dataset Feature Distribution Visual Summary */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-md)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LuActivity style={{ fontSize: '16px', color: 'var(--color-primary)' }} />
          <h3
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--color-text-primary)',
              margin: 0,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            Distribusi Tipe Kolom
          </h3>
        </div>

        {/* Visual Bar */}
        <div
          style={{
            height: '10px',
            backgroundColor: 'var(--color-border)',
            borderRadius: 'var(--radius-full)',
            overflow: 'hidden',
            display: 'flex',
          }}
        >
          <div
            style={{
              width: `${numPct}%`,
              height: '100%',
              backgroundColor: 'var(--color-primary)',
              transition: 'width 300ms ease',
            }}
            title={`Numerik: ${numCount} (${numPct}%)`}
          />
          <div
            style={{
              width: `${catPct}%`,
              height: '100%',
              backgroundColor: 'var(--color-accent)',
              transition: 'width 300ms ease',
            }}
            title={`Kategorikal: ${catCount} (${catPct}%)`}
          />
          {textCount > 0 && (
            <div
              style={{
                width: `${textPct}%`,
                height: '100%',
                backgroundColor: 'var(--color-info)',
                transition: 'width 300ms ease',
              }}
              title={`Teks: ${textCount} (${textPct}%)`}
            />
          )}
        </div>

        {/* Legend */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', justifyContent: 'space-between', fontSize: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--color-primary)' }} />
            <span style={{ color: 'var(--color-text-secondary)' }}>Numerik ({numCount})</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--color-accent)' }} />
            <span style={{ color: 'var(--color-text-secondary)' }}>Kategorikal ({catCount})</span>
          </div>
          {textCount > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--color-info)' }} />
              <span style={{ color: 'var(--color-text-secondary)' }}>Teks ({textCount})</span>
            </div>
          )}
        </div>
      </div>

      {!hasPlots && (
        <div
          style={{
            backgroundColor: 'var(--color-surface-raised)',
            border: '1px dashed var(--color-border)',
            borderRadius: 'var(--radius-md)',
            padding: '16px',
            display: 'flex',
            gap: '12px',
            alignItems: 'flex-start',
          }}
        >
          <LuInfo style={{ fontSize: '16px', color: 'var(--color-primary)', flexShrink: 0, marginTop: '2px' }} />
          <p style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', margin: 0, lineHeight: 1.5 }}>
            Grafik EDA, matriks korelasi, dan plot evaluasi model akan otomatis ditambahkan ke panel ini setelah step pipeline dieksekusi.
          </p>
        </div>
      )}
    </div>
  )
}
