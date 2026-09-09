// filepath: src/shared/components/ExpandTableModal.tsx
import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { LuX, LuTable, LuRefreshCw } from 'react-icons/lu'
import { tauriInvoke } from '../utils/tauri'
import type { DatasetProfile as DatasetProfileType } from '../../types'

interface ExpandTableModalProps {
  isOpen: boolean
  onClose: () => void
  profile: DatasetProfileType | null
  varName?: string
  filePath?: string
}

interface SessionPreviewResponse {
  shape: [number, number]
  columns: string[]
  dtypes: Record<string, string>
  total_rows: number
  total_columns: number
  data: Record<string, unknown>[]
}

export function ExpandTableModal({ isOpen, onClose, profile, varName = 'df', filePath }: ExpandTableModalProps) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [columns, setColumns] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [fetchLimit, setFetchLimit] = useState<number>(500)
  const [totalRows, setTotalRows] = useState<number>(0)
  const [totalCols, setTotalCols] = useState<number>(0)

  useEffect(() => {
    if (!isOpen || !profile) return

    setColumns(profile.columns || [])
    setRows((profile.sample as Record<string, unknown>[]) || [])
    setTotalRows(profile.shape?.[0] || profile.sample?.length || 0)
    setTotalCols(profile.shape?.[1] || profile.columns?.length || 0)

    let isMounted = true
    setIsLoading(true)

    tauriInvoke<SessionPreviewResponse>('cmd_get_session_preview', {
      limit: fetchLimit,
      offset: 0,
      dfName: varName,
      filePath: filePath || undefined,
    })
      .then((res) => {
        if (isMounted && res) {
          if (res.data && res.data.length > 0) {
            setRows(res.data)
          }
          if (res.columns && res.columns.length > 0) {
            setColumns(res.columns)
          }
          if (typeof res.total_rows === 'number') {
            setTotalRows(res.total_rows)
          } else if (res.shape && typeof res.shape[0] === 'number') {
            setTotalRows(res.shape[0])
          }
          if (typeof res.total_columns === 'number') {
            setTotalCols(res.total_columns)
          } else if (res.shape && typeof res.shape[1] === 'number') {
            setTotalCols(res.shape[1])
          }
        }
      })
      .catch((err) => {
        console.error('Preview fetch error:', err)
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [isOpen, profile, varName, filePath, fetchLimit])

  if (!isOpen || !profile) return null

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        backdropFilter: 'blur(4px)',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '92vw',
          maxWidth: '1350px',
          height: '85vh',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '14px 20px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--color-surface)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                backgroundColor: 'var(--color-primary-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-primary)',
              }}
            >
              <LuTable size={18} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
                  Pratinjau Data Lengkap
                </h2>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '9999px',
                    backgroundColor: 'var(--color-surface-raised)',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-primary)',
                  }}
                >
                  {varName}
                </span>
              </div>
              <p style={{ fontSize: '12px', color: 'var(--color-text-tertiary)', margin: '2px 0 0 0' }}>
                {totalRows.toLocaleString()} baris × {totalCols} kolom {rows.length > 0 ? `(Menampilkan ${rows.length} baris)` : ''}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {fetchLimit < totalRows && (
              <button
                onClick={() => setFetchLimit((prev) => Math.min(prev + 500, totalRows))}
                disabled={isLoading}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface-raised)',
                  color: 'var(--color-text-secondary)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: isLoading ? 'not-allowed' : 'pointer',
                }}
              >
                <LuRefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
                Muat Lebih Banyak ({Math.min(fetchLimit, totalRows)} / {totalRows.toLocaleString()})
              </button>
            )}
            <button
              onClick={onClose}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--color-text-tertiary)',
                cursor: 'pointer',
                padding: '6px',
                borderRadius: '6px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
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
              <LuX size={18} />
            </button>
          </div>
        </div>

        {/* Modal Content / Scrollable Table */}
        <div style={{ flex: 1, overflow: 'auto', backgroundColor: 'var(--color-ground)' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'separate',
              borderSpacing: 0,
              fontSize: '12px',
              fontFamily: 'inherit',
            }}
          >
            <thead>
              <tr>
                <th
                  style={{
                    position: 'sticky',
                    top: 0,
                    left: 0,
                    zIndex: 3,
                    padding: '8px 12px',
                    textAlign: 'center',
                    fontWeight: 600,
                    fontSize: '11px',
                    color: 'var(--color-text-tertiary)',
                    backgroundColor: 'var(--color-surface)',
                    borderBottom: '2px solid var(--color-border)',
                    borderRight: '1px solid var(--color-border)',
                    minWidth: '50px',
                  }}
                >
                  #
                </th>
                {columns.map((col) => (
                  <th
                    key={col}
                    style={{
                      position: 'sticky',
                      top: 0,
                      zIndex: 2,
                      padding: '8px 14px',
                      textAlign: 'left',
                      fontWeight: 600,
                      color: 'var(--color-text-primary)',
                      backgroundColor: 'var(--color-surface)',
                      borderBottom: '2px solid var(--color-border)',
                      borderRight: '1px solid var(--color-border-subtle)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span>{col}</span>
                      {profile.dtypes?.[col] && (
                        <span style={{ fontSize: '10px', color: 'var(--color-text-tertiary)', fontWeight: 400 }}>
                          {profile.dtypes[col]}
                        </span>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr
                  key={idx}
                  style={{
                    backgroundColor: idx % 2 === 0 ? 'transparent' : 'var(--color-surface-subtle)',
                    transition: 'background-color 100ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = idx % 2 === 0 ? 'transparent' : 'var(--color-surface-subtle)'
                  }}
                >
                  <td
                    style={{
                      position: 'sticky',
                      left: 0,
                      zIndex: 1,
                      padding: '6px 12px',
                      textAlign: 'center',
                      fontSize: '11px',
                      color: 'var(--color-text-tertiary)',
                      backgroundColor: idx % 2 === 0 ? 'var(--color-surface)' : 'var(--color-surface-subtle)',
                      borderBottom: '1px solid var(--color-border-subtle)',
                      borderRight: '1px solid var(--color-border)',
                      fontWeight: 500,
                    }}
                  >
                    {idx + 1}
                  </td>
                  {columns.map((col) => {
                    const val = row[col]
                    const strVal = val === null || val === undefined ? '' : String(val)
                    return (
                      <td
                        key={col}
                        style={{
                          padding: '6px 14px',
                          color: 'var(--color-text-secondary)',
                          borderBottom: '1px solid var(--color-border-subtle)',
                          borderRight: '1px solid var(--color-border-subtle)',
                          whiteSpace: 'nowrap',
                          maxWidth: '300px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                        title={strVal}
                      >
                        {strVal}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>,
    document.body
  )
}
