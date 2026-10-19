// filepath: src/features/workspace/components/DataPreviewView.tsx
import { useState, useEffect, useMemo } from 'react'
import { LuTable, LuFileUp, LuFileSpreadsheet } from 'react-icons/lu'
import { usePipelineStore } from '../../../stores/pipeline'
import { DatasetProfile } from './DatasetProfile'
import { tauriInvoke } from '../../../shared/utils/tauri'
import type { DatasetProfile as DatasetProfileType } from '../../../types'

interface DataPreviewViewProps {
  onSelectFilesTab: () => void
}

interface LivePreviewResponse {
  shape: [number, number]
  columns: string[]
  dtypes: Record<string, string>
  total_rows: number
  total_columns: number
  data: Record<string, unknown>[]
}

export function DataPreviewView({ onSelectFilesTab }: DataPreviewViewProps) {
  const datasetProfile = usePipelineStore((s) => s.datasetProfile)
  const csvPath = usePipelineStore((s) => s.csvPath)
  const secondaryFiles = usePipelineStore((s) => s.secondaryFiles)
  const selectedPreviewVar = usePipelineStore((s) => s.selectedPreviewVar)
  const setSelectedPreviewVar = usePipelineStore((s) => s.setSelectedPreviewVar)

  const [livePreview, setLivePreview] = useState<LivePreviewResponse | null>(null)
  const [isFetchingLive, setIsFetchingLive] = useState(false)

  const primaryFileName = csvPath ? csvPath.split(/[/\\]/).pop() || 'dataset.csv' : 'dataset.csv'

  const availableFiles = useMemo(() => {
    const list = [{ varName: 'df', label: 'Dataset Utama (df)', fileName: primaryFileName, filePath: csvPath || undefined }]
    secondaryFiles.forEach((file) => {
      list.push({
        varName: file.varName,
        label: file.varName,
        fileName: file.fileName,
        filePath: file.filePath,
      })
    })
    return list
  }, [primaryFileName, csvPath, secondaryFiles])

  const activeFilePath = useMemo(() => {
    return availableFiles.find((f) => f.varName === selectedPreviewVar)?.filePath
  }, [availableFiles, selectedPreviewVar])

  // Fetch live preview from sidecar if not in primary or pre-cached secondary profile
  useEffect(() => {
    let isMounted = true
    if (!datasetProfile) return

    if (selectedPreviewVar === 'df') {
      setLivePreview(null)
      return
    }

    const preCached = datasetProfile.secondary_profiles?.[selectedPreviewVar]
    if (preCached) {
      setLivePreview(null)
      return
    }

    setIsFetchingLive(true)
    tauriInvoke<LivePreviewResponse>('cmd_get_session_preview', {
      limit: 10,
      offset: 0,
      dfName: selectedPreviewVar,
    })
      .then((res) => {
        if (isMounted && res) {
          setLivePreview(res)
        }
      })
      .catch(() => {
        if (isMounted) setLivePreview(null)
      })
      .finally(() => {
        if (isMounted) setIsFetchingLive(false)
      })

    return () => {
      isMounted = false
    }
  }, [selectedPreviewVar, datasetProfile])

  const activeProfile = useMemo<DatasetProfileType | null>(() => {
    if (!datasetProfile) return null
    if (selectedPreviewVar === 'df') return datasetProfile

    const preCached = datasetProfile.secondary_profiles?.[selectedPreviewVar]
    if (preCached) return preCached

    if (livePreview) {
      return {
        shape: [livePreview.total_rows, livePreview.total_columns],
        columns: livePreview.columns,
        dtypes: livePreview.dtypes,
        missing_values: {},
        missing_ratio: {},
        numeric_cols: livePreview.columns.filter(
          (c) => livePreview.dtypes[c]?.includes('int') || livePreview.dtypes[c]?.includes('float')
        ),
        categorical_cols: livePreview.columns.filter(
          (c) => !livePreview.dtypes[c]?.includes('int') && !livePreview.dtypes[c]?.includes('float')
        ),
        unique_counts: {},
        sample: livePreview.data,
        problem_type: null,
        target_candidates: [],
      }
    }

    return null
  }, [selectedPreviewVar, datasetProfile, livePreview])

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
          <LuTable style={{ fontSize: '20px', color: 'var(--color-text-secondary)' }} />
        </div>
        <p style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-secondary)', margin: '0 0 4px 0' }}>
          Belum Ada Data
        </p>
        <p style={{ fontSize: '12px', margin: '0 0 16px 0', lineHeight: 1.5 }}>
          Upload file CSV di tab Files untuk melihat pratinjau data, tipe kolom, dan nilai hilang.
        </p>
        <button
          onClick={onSelectFilesTab}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 16px',
            borderRadius: 'var(--radius-sm)',
            border: 'none',
            backgroundColor: 'var(--color-primary)',
            color: '#ffffff',
            fontSize: '12px',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          <LuFileUp style={{ fontSize: '14px' }} />
          Buka Tab Files
        </button>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* File Switcher Dropdown */}
      {availableFiles.length > 1 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <label
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--color-text-tertiary)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <LuFileSpreadsheet size={13} />
            <span>Pilih Dataset / Variable:</span>
          </label>
          <div style={{ position: 'relative', width: '100%' }}>
            <select
              value={selectedPreviewVar}
              onChange={(e) => setSelectedPreviewVar(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                fontSize: '12px',
                fontWeight: 500,
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-surface)',
                color: 'var(--color-text-primary)',
                outline: 'none',
                cursor: 'pointer',
                boxSizing: 'border-box',
              }}
            >
              {availableFiles.map((file) => (
                <option key={file.varName} value={file.varName}>
                  {file.label} ({file.fileName})
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {isFetchingLive ? (
        <div style={{ padding: '20px', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: '12px' }}>
          Memuat pratinjau {selectedPreviewVar}...
        </div>
      ) : activeProfile ? (
        <DatasetProfile profile={activeProfile} varName={selectedPreviewVar} filePath={activeFilePath} />
      ) : (
        <div style={{ padding: '20px', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: '12px' }}>
          Pratinjau data {selectedPreviewVar} belum tersedia. Jalankan step 'Import & Load Data' untuk memuat ke kernel.
        </div>
      )}
    </div>
  )
}
