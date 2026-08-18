import { useState, useEffect } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { getCurrentWindow } from '@tauri-apps/api/window'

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
              const filePath = paths[0]
              if (filePath.toLowerCase().endsWith('.csv')) {
                onSelectPath(filePath)
              }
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
  }, [onSelectPath])

  function getPath(file: File): string {
    return (file as unknown as { path?: string }).path || file.name
  }

  async function handleBrowse() {
    try {
      const selected = await open({
        filters: [{ name: 'CSV', extensions: ['csv'] }],
        multiple: false,
      })
      if (selected && typeof selected === 'string') {
        await onSelectPath(selected)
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
      // Jika path hanya nama file (misal HTML input sandbox), sarankan klik Browse
      if (path && !path.includes('/') && !path.includes('\\')) {
        handleBrowse()
      } else if (path) {
        onSelectPath(path)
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

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file && file.name.endsWith('.csv')) {
      const path = getPath(file)
      if (path && (path.includes('/') || path.includes('\\'))) {
        await onSelectPath(path)
      } else {
        // Fallback ke native dialog jika drop HTML biasa tidak memberikan full path
        await handleBrowse()
      }
    }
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
        style={{
          border: `2px dashed ${dragging ? 'var(--color-primary)' : 'var(--color-border)'}`,
          borderRadius: '12px',
          backgroundColor: dragging ? 'var(--color-primary-subtle)' : 'var(--color-surface)',
          padding: '48px 32px',
          textAlign: 'center',
          transition: 'all 150ms ease-out',
          cursor: 'pointer',
        }}
        onClick={handleBrowse}
      >
        {isLoading ? (
          <div style={{ color: 'var(--color-text-secondary)' }}>
            <div style={{
              width: '32px',
              height: '32px',
              border: '3px solid var(--color-border)',
              borderTopColor: 'var(--color-primary)',
              borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
              margin: '0 auto 16px',
            }} />
            <p style={{ fontSize: '14px', margin: 0 }}>Memproses dataset...</p>
          </div>
        ) : (
          <>
            {/* Icon */}
            <svg
              width="48"
              height="48"
              viewBox="0 0 48 48"
              fill="none"
              style={{ margin: '0 auto 16px', display: 'block' }}
            >
              <rect width="48" height="48" rx="10" fill="var(--color-primary-subtle)" />
              <path
                d="M24 14v14M17 21l7-7 7 7"
                stroke="var(--color-primary)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M14 34h20"
                stroke="var(--color-primary)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>

            <p style={{
              fontSize: '16px',
              fontWeight: 500,
              color: 'var(--color-text-primary)',
              margin: '0 0 8px',
            }}>
              {dragging ? 'Lepaskan file di sini' : 'Upload Dataset CSV'}
            </p>
            <p style={{
              fontSize: '13px',
              color: 'var(--color-text-tertiary)',
              margin: '0 0 20px',
            }}>
              Drag & drop file CSV, atau klik untuk browse
            </p>
            <button
              onClick={(e) => { e.stopPropagation(); handleBrowse() }}
              style={{
                backgroundColor: 'var(--color-primary)',
                color: 'white',
                border: 'none',
                borderRadius: '8px',
                padding: '10px 24px',
                fontSize: '14px',
                fontWeight: 500,
                cursor: 'pointer',
                fontFamily: 'inherit',
                transition: 'background-color 150ms ease-out',
              }}
              onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-primary-hover)')}
              onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'var(--color-primary)')}
            >
              Browse File
            </button>
            <p style={{
              fontSize: '12px',
              color: 'var(--color-text-tertiary)',
              margin: '16px 0 0',
            }}>
              Maksimal 50MB · Format .csv
            </p>
          </>
        )}
      </div>

      {/* Error */}
      {error && (
        <div style={{
          marginTop: '12px',
          padding: '12px 16px',
          backgroundColor: 'var(--color-error-subtle)',
          border: '1px solid var(--color-error)',
          borderRadius: '8px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <span style={{ fontSize: '13px', color: 'var(--color-error)' }}>{error}</span>
          <button
            onClick={onClearError}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-error)',
              cursor: 'pointer',
              fontSize: '16px',
              lineHeight: 1,
              padding: '0 4px',
            }}
          >×</button>
        </div>
      )}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </>
  )
}