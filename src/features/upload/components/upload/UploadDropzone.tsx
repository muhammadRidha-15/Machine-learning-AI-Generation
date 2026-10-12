import { useState, useEffect, useRef } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { LuUpload, LuFileSpreadsheet, LuLoaderCircle, LuCircleAlert } from 'react-icons/lu'

interface UploadDropzoneProps {
  isLoading: boolean
  error: string | null
  fileInputRef: React.RefObject<HTMLInputElement | null>
  onSelectPath: (path: string) => void
  onClearError: () => void
}

export function UploadDropzone({
  isLoading,
  error,
  fileInputRef,
  onSelectPath,
  onClearError,
}: UploadDropzoneProps) {
  const [dragging, setDragging] = useState(false)
  const onSelectPathRef = useRef(onSelectPath)

  useEffect(() => {
    onSelectPathRef.current = onSelectPath
  })

  // Native Tauri drag & drop listener untuk mendeteksi file drop dengan absolute path OS
  useEffect(() => {
    let unlistenFn: (() => void) | undefined

    const setupListener = async () => {
      try {
        const appWindow = getCurrentWindow()
        const unlisten = await appWindow.onDragDropEvent((event) => {
          if (event.payload.type === 'over') {
            setDragging(true)
          } else if (event.payload.type === 'leave') {
            setDragging(false)
          } else if (event.payload.type === 'drop') {
            setDragging(false)
            const paths = event.payload.paths
            if (paths && paths.length > 0) {
              const csvPaths = paths.filter((p) => p.toLowerCase().endsWith('.csv'))
              csvPaths.forEach((fp) => {
                onSelectPathRef.current(fp)
              })
            }
          }
        })
        unlistenFn = unlisten
      } catch (err) {
        console.warn('Native drag drop listener failed:', err)
      }
    }

    setupListener()

    return () => {
      if (unlistenFn) unlistenFn()
    }
  }, [])

  function getPath(file: File): string {
    return (file as unknown as { path?: string }).path || file.name
  }

  async function handleBrowse() {
    try {
      const selected = await open({
        filters: [{ name: 'CSV', extensions: ['csv'] }],
        multiple: true,
      })
      if (selected) {
        if (fileInputRef.current) {
          fileInputRef.current.value = ''
        }
        const paths = Array.isArray(selected) ? selected : [selected]
        for (const p of paths) {
          await onSelectPathRef.current(p)
        }
        return
      }
    } catch {
      fileInputRef.current?.click()
    }
  }

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) {
      const path = getPath(file)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      if (path && !path.includes('/') && !path.includes('\\')) {
        handleBrowse()
      } else if (path) {
        onSelectPathRef.current(path)
      }
    }
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault()
    setDragging(true)
  }

  function handleDragLeave() {
    setDragging(false)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragging(false)
  }

  return (
    <>
      <input
        type="file"
        ref={fileInputRef}
        accept=".csv"
        style={{ display: 'none' }}
        onChange={handleFileInputChange}
      />

      {/* Drop zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={handleBrowse}
        style={{
          border: dragging
            ? '2px dashed var(--color-primary)'
            : '2px dashed var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          padding: '32px 20px',
          textAlign: 'center',
          cursor: isLoading ? 'not-allowed' : 'pointer',
          backgroundColor: dragging
            ? 'var(--color-primary-subtle)'
            : 'var(--color-surface)',
          transition: 'all 150ms ease-out',
          position: 'relative',
        }}
      >
        {isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
            <LuLoaderCircle size={32} className="animate-spin" style={{ color: 'var(--color-primary)' }} />
            <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--color-text-primary)' }}>
              Memproses & Profiling CSV...
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: 'var(--radius-lg)',
                backgroundColor: 'var(--color-primary-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {dragging ? (
                <LuFileSpreadsheet size={24} style={{ color: 'var(--color-primary)' }} />
              ) : (
                <LuUpload size={24} style={{ color: 'var(--color-primary)' }} />
              )}
            </div>
            <div>
              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                Klik untuk buka file CSV
              </span>
              <span style={{ fontSize: '14px', color: 'var(--color-text-secondary)', display: 'block', marginTop: '2px' }}>
                atau seret & lepaskan file CSV ke sini
              </span>
            </div>
            <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>
              Mendukung file .csv hingga 50MB
            </span>
          </div>
        )}
      </div>

      {/* Error alert */}
      {error && (
        <div
          style={{
            marginTop: '12px',
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid var(--color-error, #ef4444)',
            color: 'var(--color-error, #ef4444)',
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <LuCircleAlert size={16} />
            <span>{error}</span>
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation()
              onClearError()
            }}
            style={{
              background: 'none',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: '12px',
              textDecoration: 'underline',
            }}
          >
            Tutup
          </button>
        </div>
      )}
    </>
  )
}
