// filepath: src/shared/components/DataPreviewView.tsx
import { useState, useEffect, useMemo } from 'react'
import { LuTable, LuFileUp, LuFileSpreadsheet } from 'react-icons/lu'
import { usePipelineStore } from '../../stores/pipeline'
import { DatasetProfile } from './DatasetProfile'
import { tauriInvoke } from '../utils/tauri'
import type { DatasetProfile as DatasetProfileType } from '../../types'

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
    const list = [{ varName: 'df', label: 'Dataset Utama (df)', fileName: primaryFileName }]
    secondaryFiles.forEach((file) => {
      list.push({
        varName: file.varName,
        label: file.varName,
        fileName: file.fileName,
      })
    })
    return list
  }, [primaryFileName, secondaryFiles])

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
            borderRadius: '12px',
            backgroundColor: 'var(--color-surface-raised)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '12px',
          }}
        >
          <LuTable style={{ fontSize: '22px', color: 'var(--color-text-secondary)' }} />
        </div>
        <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-secondary)', margin: '0 0 4px 0' }}>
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
            gap: '6px',
            padding: '7px 14px',
            borderRadius: '6px',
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
      {/* File Switcher Tabs */}
      {availableFiles.length > 1 && (
        <div
          style={{
            display: 'flex',
            gap: '6px',
            overflowX: 'auto',
            paddingBottom: '4px',
          }}
        >
          {availableFiles.map((file) => {
            const isActive = selectedPreviewVar === file.varName
            return (
              <button
                key={file.varName}
                onClick={() => setSelectedPreviewVar(file.varName)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: isActive
                    ? '1px solid var(--color-primary)'
                    : '1px solid var(--color-border)',
                  backgroundColor: isActive
                    ? 'var(--color-primary-subtle)'
                    : 'var(--color-surface)',
                  color: isActive ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                  fontSize: '12px',
                  fontWeight: isActive ? 600 : 400,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  transition: 'all 120ms ease-out',
                }}
              >
                <LuFileSpreadsheet size={14} />
                <span>{file.label}</span>
                <span style={{ fontSize: '10px', opacity: 0.7 }}>({file.fileName})</span>
              </button>
            )
          })}
        </div>
      )}

      {isFetchingLive ? (
        <div style={{ padding: '20px', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: '12px' }}>
          Memuat pratinjau {selectedPreviewVar}...
        </div>
      ) : activeProfile ? (
        <DatasetProfile profile={activeProfile} />
      ) : (
        <div style={{ padding: '20px', textAlign: 'center', color: 'var(--color-text-tertiary)', fontSize: '12px' }}>
          Pratinjau data {selectedPreviewVar} belum tersedia. Jalankan step 'Import & Load Data' untuk memuat ke kernel.
        </div>
      )}
    </div>
  )
}
