// filepath: src/shared/components/FilesView.tsx
import { open } from '@tauri-apps/plugin-dialog'
import { LuFileText, LuFileSpreadsheet, LuPlus, LuTrash2, LuPlay } from 'react-icons/lu'
import { usePipelineStore } from '../../stores/pipeline'
import { CSVUploader } from '../../features/upload/components/CSVUploader'
import { LABEL_STYLE } from '../constants'

export function FilesView() {
  const csvPath = usePipelineStore((s) => s.csvPath)
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const secondaryFiles = usePipelineStore((s) => s.secondaryFiles)
  const addSecondaryFile = usePipelineStore((s) => s.addSecondaryFile)
  const removeSecondaryFile = usePipelineStore((s) => s.removeSecondaryFile)
  const plannedSteps = usePipelineStore((s) => s.plannedSteps)
  const setMultiFileModalState = usePipelineStore((s) => s.setMultiFileModalState)

  const filename = csvPath ? csvPath.split(/[/\\]/).pop() || 'dataset.csv' : 'dataset.csv'

  const handlePickSecondaryFile = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      })
      if (selected && typeof selected === 'string') {
        addSecondaryFile(selected)
      }
    } catch (err) {
      console.error('Pick secondary file error:', err)
    }
  }

  const handleLoadSecondaryToStep = (file: { filePath: string; fileName: string }) => {
    const loadStep = plannedSteps.find((s) => s.step_type === 'load_data')
    const loadScript = loadStep?.generated_script || ''
    let count = 2
    while (loadScript.includes(`df${count}`)) {
      count++
    }
    setMultiFileModalState({
      filePath: file.filePath,
      fileName: file.fileName,
      suggestedVarName: `df${count}`,
    })
  }

  if (!datasetProfile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <section>
          <h2 style={LABEL_STYLE}>Upload Dataset CSV</h2>
          <CSVUploader />
        </section>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Dataset Utama */}
      <section>
        <h2 style={LABEL_STYLE}>Dataset Utama</h2>
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-primary-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <LuFileText style={{ fontSize: '16px', color: 'var(--color-primary)' }} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: '13px',
                fontWeight: 600,
                color: 'var(--color-text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={filename}
            >
              {filename}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', marginTop: '2px' }}>
              {datasetProfile.shape[0].toLocaleString()} baris × {datasetProfile.shape[1]} kolom
            </div>
          </div>
        </div>
      </section>

      {/* Storage Sementara (File Sekunder) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={LABEL_STYLE}>Storage Sementara</h2>
          <button
            onClick={handlePickSecondaryFile}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-primary)',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '2px 6px',
              borderRadius: '4px',
            }}
          >
            <LuPlus size={13} />
            Tambah File
          </button>
        </div>

        {secondaryFiles.length === 0 ? (
          <div
            style={{
              padding: '16px',
              borderRadius: '8px',
              border: '1px dashed var(--color-border)',
              backgroundColor: 'var(--color-surface)',
              textAlign: 'center',
            }}
          >
            <p style={{ fontSize: '11px', color: 'var(--color-text-tertiary)', margin: 0 }}>
              Belum ada file sekunder. Klik "+ Tambah File" untuk menampung file CSV tambahan.
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {secondaryFiles.map((file) => (
              <div
                key={file.filePath}
                style={{
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: '8px',
                  padding: '8px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  transition: 'all 120ms ease-out',
                }}
              >
                <LuFileSpreadsheet style={{ color: 'var(--color-primary)', fontSize: '15px', flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 500,
                      color: 'var(--color-text-primary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={file.fileName}
                  >
                    {file.fileName}
                  </div>
                </div>
                <button
                  onClick={() => handleLoadSecondaryToStep(file)}
                  title="Load file ke Step Import Data"
                  style={{
                    background: 'none',
                    border: '1px solid var(--color-primary)',
                    borderRadius: '4px',
                    color: 'var(--color-primary)',
                    padding: '2px 6px',
                    fontSize: '10px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '2px',
                  }}
                >
                  <LuPlay size={10} />
                  Load
                </button>
                <button
                  onClick={() => removeSecondaryFile(file.filePath)}
                  title="Hapus dari storage sementara"
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--color-text-tertiary)',
                    cursor: 'pointer',
                    padding: '2px',
                    borderRadius: '4px',
                    display: 'flex',
                  }}
                >
                  <LuTrash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
