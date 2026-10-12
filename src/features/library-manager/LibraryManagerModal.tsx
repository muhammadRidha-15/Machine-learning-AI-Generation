// filepath: src/features/library-manager/LibraryManagerModal.tsx

import { useState, useEffect } from 'react'
import {
  LuPackage,
  LuX,
  LuSearch,
  LuDownload,
  LuTrash2,
  LuRefreshCw,
  LuCheck,
  LuInfo,
  LuCircleAlert,
} from 'react-icons/lu'
import { usePackageManager } from './usePackageManager'
import type { PackageItem } from './library-manager.types'

interface LibraryManagerModalProps {
  isOpen: boolean
  onClose: () => void
}

type TabType = 'required' | 'optional'

interface NotificationState {
  type: 'success' | 'error'
  message: string
}

export function LibraryManagerModal({ isOpen, onClose }: LibraryManagerModalProps) {
  const [activeTab, setActiveTab] = useState<TabType>('required')
  const [searchQuery, setSearchQuery] = useState('')
  const [customPackageInput, setCustomPackageInput] = useState('')
  const [notification, setNotification] = useState<NotificationState | null>(null)

  const {
    packages,
    pythonVersion,
    environmentPath,
    isLoading,
    operatingPackage,
    error,
    refreshPackages,
    installPackage,
    uninstallPackage,
    requiredPackages,
    optionalPackages,
  } = usePackageManager(false)

  useEffect(() => {
    if (isOpen) {
      refreshPackages()
      setNotification(null)
      setSearchQuery('')
      setCustomPackageInput('')
    }
  }, [isOpen, refreshPackages])

  if (!isOpen) return null

  const showNotice = (type: 'success' | 'error', message: string) => {
    setNotification({ type, message })
    setTimeout(() => {
      setNotification((prev) => (prev?.message === message ? null : prev))
    }, 5000)
  }

  const handleInstall = async (pkgName: string) => {
    try {
      const res = await installPackage(pkgName)
      if (res.success) {
        showNotice('success', `Berhasil menginstall paket ${pkgName}`)
        if (customPackageInput.toLowerCase() === pkgName.toLowerCase()) {
          setCustomPackageInput('')
        }
      } else {
        showNotice('error', `Gagal menginstall ${pkgName}: ${res.message}`)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      showNotice('error', msg)
    }
  }

  const handleUninstall = async (pkgName: string) => {
    try {
      const res = await uninstallPackage(pkgName)
      if (res.success) {
        showNotice('success', `Berhasil menghapus paket ${pkgName}`)
      } else {
        showNotice('error', `Gagal menghapus ${pkgName}: ${res.message}`)
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      showNotice('error', msg)
    }
  }

  const filteredOptional = optionalPackages.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const filteredRequired = requiredPackages.filter((p) =>
    p.name.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        backdropFilter: 'blur(2px)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: 'var(--color-surface-raised, #ffffff)',
          border: '1px solid var(--color-border, #e5e7eb)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          width: '100%',
          maxWidth: '680px',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--color-border, #e5e7eb)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'rgba(61, 122, 95, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-primary)',
              }}
            >
              <LuPackage size={18} />
            </div>
            <div>
              <h2
                style={{
                  fontSize: '16px',
                  fontWeight: 600,
                  color: 'var(--color-text-primary, #111827)',
                  margin: 0,
                }}
              >
                Python Library & Package Manager
              </h2>
              {pythonVersion && (
                <span
                  style={{
                    fontSize: '12px',
                    color: 'var(--color-text-tertiary, #6b7280)',
                  }}
                >
                  Env: v{pythonVersion} ({environmentPath || 'active python'})
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              onClick={refreshPackages}
              disabled={isLoading || operatingPackage !== null}
              title="Refresh daftar package"
              style={{
                background: 'none',
                border: '1px solid var(--color-border, #e5e7eb)',
                borderRadius: 'var(--radius-sm)',
                padding: '6px',
                cursor: isLoading ? 'not-allowed' : 'pointer',
                color: 'var(--color-text-secondary, #4b5563)',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <LuRefreshCw
                size={14}
                style={{ animation: isLoading ? 'spin 1s linear infinite' : 'none' }}
              />
            </button>

            <button
              onClick={onClose}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--color-text-tertiary, #6b7280)',
                padding: '4px',
                borderRadius: 'var(--radius-sm)',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <LuX size={18} />
            </button>
          </div>
        </div>

        {/* Toast / Notification Banner */}
        {notification && (
          <div
            style={{
              padding: '10px 20px',
              fontSize: '12px',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor:
                notification.type === 'success' ? 'rgba(61, 122, 95, 0.12)' : '#FEF2F2',
              color: notification.type === 'success' ? 'var(--color-primary)' : 'var(--color-error)',
              borderBottom: '1px solid var(--color-border, #e5e7eb)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {notification.type === 'success' ? <LuCheck size={16} /> : <LuCircleAlert size={16} />}
              <span>{notification.message}</span>
            </div>
            <button
              onClick={() => setNotification(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
            >
              <LuX size={14} />
            </button>
          </div>
        )}

        {error && !notification && (
          <div
            style={{
              padding: '10px 20px',
              fontSize: '12px',
              backgroundColor: '#FEF2F2',
              color: 'var(--color-error)',
              borderBottom: '1px solid var(--color-border, #e5e7eb)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <LuInfo size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Custom Package Installer & Search Toolbar */}
        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--color-border, #e5e7eb)',
            backgroundColor: 'var(--color-surface, #f9fafb)',
            display: 'flex',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          {/* Search Bar */}
          <div style={{ flex: 1, minWidth: '200px', position: 'relative' }}>
            <LuSearch
              size={14}
              style={{
                position: 'absolute',
                left: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-text-tertiary, #9ca3af)',
              }}
            />
            <input
              type="text"
              placeholder="Cari package..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '6px 12px 6px 30px',
                fontSize: '12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border, #d1d5db)',
                backgroundColor: 'var(--color-surface-raised, #ffffff)',
                color: 'var(--color-text-primary, #111827)',
                outline: 'none',
              }}
            />
          </div>

          {/* Install Custom Package Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (customPackageInput.trim()) {
                handleInstall(customPackageInput.trim())
              }
            }}
            style={{ display: 'flex', gap: '8px', flex: 1, minWidth: '240px' }}
          >
            <input
              type="text"
              placeholder="Install paket pip kustom (mis: xgboost)..."
              value={customPackageInput}
              onChange={(e) => setCustomPackageInput(e.target.value)}
              disabled={operatingPackage !== null}
              style={{
                flex: 1,
                padding: '6px 12px',
                fontSize: '12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border, #d1d5db)',
                backgroundColor: 'var(--color-surface-raised, #ffffff)',
                color: 'var(--color-text-primary, #111827)',
                outline: 'none',
              }}
            />
            <button
              type="submit"
              disabled={!customPackageInput.trim() || operatingPackage !== null}
              style={{
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 500,
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--color-primary)',
                color: '#ffffff',
                border: 'none',
                cursor: !customPackageInput.trim() || operatingPackage !== null ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                opacity: !customPackageInput.trim() || operatingPackage !== null ? 0.6 : 1,
              }}
            >
              {operatingPackage === customPackageInput.trim() ? (
                <LuRefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} />
              ) : (
                <LuDownload size={13} />
              )}
              <span>Install</span>
            </button>
          </form>
        </div>

        {/* Tab Selector */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid var(--color-border, #e5e7eb)',
            padding: '0 20px',
            backgroundColor: 'var(--color-surface, #f9fafb)',
          }}
        >
          <button
            onClick={() => setActiveTab('required')}
            style={{
              padding: '8px 16px',
              fontSize: '14px',
              fontWeight: 500,
              color:
                activeTab === 'required'
                  ? 'var(--color-primary)'
                  : 'var(--color-text-secondary, #4b5563)',
              borderBottom:
                activeTab === 'required'
                  ? '2px solid var(--color-primary)'
                  : '2px solid transparent',
              background: 'none',
              borderLeft: 'none',
              borderRight: 'none',
              borderTop: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span>Required ML Dependencies</span>
            <span
              style={{
                fontSize: '10px',
                padding: '2px 8px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'rgba(61, 122, 95, 0.15)',
                color: 'var(--color-primary)',
              }}
            >
              {requiredPackages.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('optional')}
            style={{
              padding: '8px 16px',
              fontSize: '14px',
              fontWeight: 500,
              color:
                activeTab === 'optional'
                  ? 'var(--color-primary)'
                  : 'var(--color-text-secondary, #4b5563)',
              borderBottom:
                activeTab === 'optional'
                  ? '2px solid var(--color-primary)'
                  : '2px solid transparent',
              background: 'none',
              borderLeft: 'none',
              borderRight: 'none',
              borderTop: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <span>Optional ML Packages</span>
            <span
              style={{
                fontSize: '10px',
                padding: '2px 8px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--color-surface-raised, #e5e7eb)',
                color: 'var(--color-text-secondary, #4b5563)',
              }}
            >
              {optionalPackages.length}
            </span>
          </button>
        </div>

        {/* Content List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '12px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            minHeight: '260px',
          }}
        >
          {isLoading && packages.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '40px 0',
                color: 'var(--color-text-tertiary, #9ca3af)',
                fontSize: '14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <LuRefreshCw size={20} style={{ animation: 'spin 1s linear infinite' }} />
              <span>Memeriksa paket Python...</span>
            </div>
          ) : activeTab === 'required' ? (
            filteredRequired.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 0', color: '#9ca3af', fontSize: '14px' }}>
                Tidak ada paket required yang cocok dengan pencarian
              </div>
            ) : (
              filteredRequired.map((pkg) => (
                <PackageRow
                  key={pkg.name}
                  pkg={pkg}
                  isOperating={operatingPackage === pkg.name}
                  onInstall={() => handleInstall(pkg.name)}
                  onUninstall={() => handleUninstall(pkg.name)}
                />
              ))
            )
          ) : filteredOptional.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px 0', color: '#9ca3af', fontSize: '14px' }}>
              Tidak ada paket opsional ML yang cocok dengan pencarian
            </div>
          ) : (
            filteredOptional.map((pkg) => (
              <PackageRow
                key={pkg.name}
                pkg={pkg}
                isOperating={operatingPackage === pkg.name}
                onInstall={() => handleInstall(pkg.name)}
                onUninstall={() => handleUninstall(pkg.name)}
              />
            ))
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--color-border, #e5e7eb)',
            backgroundColor: 'var(--color-surface, #f9fafb)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '12px',
            color: 'var(--color-text-tertiary, #6b7280)',
          }}
        >
          <span>
            {requiredPackages.filter((p) => p.status === 'installed').length}/{requiredPackages.length} Required • {optionalPackages.filter((p) => p.status === 'installed').length}/{optionalPackages.length} Optional Installed
          </span>
          <button
            onClick={onClose}
            style={{
              padding: '8px 16px',
              fontSize: '12px',
              fontWeight: 500,
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--color-border, #d1d5db)',
              backgroundColor: 'var(--color-surface-raised, #ffffff)',
              color: 'var(--color-text-primary, #111827)',
              cursor: 'pointer',
            }}
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  )
}

function PackageRow({
  pkg,
  isOperating,
  onInstall,
  onUninstall,
}: {
  pkg: PackageItem
  isOperating: boolean
  onInstall: () => void
  onUninstall: () => void
}) {
  const isInstalled = pkg.status === 'installed'

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 16px',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--color-border, #e5e7eb)',
        backgroundColor: 'var(--color-surface-raised, #ffffff)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <div
          style={{
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            backgroundColor: isInstalled ? 'rgba(61, 122, 95, 0.12)' : '#FEF2F2',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: isInstalled ? 'var(--color-primary)' : 'var(--color-error)',
          }}
        >
          {isInstalled ? <LuCheck size={14} /> : <LuX size={14} />}
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontWeight: 600, fontSize: '14px', color: 'var(--color-text-primary, #111827)' }}>
              {pkg.name}
            </span>
            {pkg.is_required && (
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 500,
                  padding: '2px 8px',
                  borderRadius: 'var(--radius-xs)',
                  backgroundColor: 'rgba(61, 122, 95, 0.1)',
                  color: 'var(--color-primary)',
                }}
              >
                Required
              </span>
            )}
          </div>
          <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary, #6b7280)' }}>
            {isInstalled ? `Versi ${pkg.version}` : 'Belum terinstall di environment'}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {isInstalled ? (
          <button
            onClick={onUninstall}
            disabled={isOperating}
            title={`Uninstall ${pkg.name}`}
            style={{
              padding: '4px 12px',
              fontSize: '12px',
              fontWeight: 500,
              borderRadius: 'var(--radius-sm)',
              border: '1px solid #FCA5A5',
              backgroundColor: '#FEF2F2',
              color: 'var(--color-error)',
              cursor: isOperating ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              opacity: isOperating ? 0.6 : 1,
            }}
          >
            {isOperating ? (
              <LuRefreshCw size={12} style={{ animation: 'spin 1s linear infinite' }} />
            ) : (
              <LuTrash2 size={12} />
            )}
            <span>Uninstall</span>
          </button>
        ) : (
          <button
            onClick={onInstall}
            disabled={isOperating}
            title={`Install ${pkg.name}`}
            style={{
              padding: '4px 12px',
              fontSize: '12px',
              fontWeight: 500,
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              cursor: isOperating ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              opacity: isOperating ? 0.6 : 1,
            }}
          >
            {isOperating ? (
              <LuRefreshCw size={12} style={{ animation: 'spin 1s linear infinite' }} />
            ) : (
              <LuDownload size={12} />
            )}
            <span>Install</span>
          </button>
        )}
      </div>
    </div>
  )
}
