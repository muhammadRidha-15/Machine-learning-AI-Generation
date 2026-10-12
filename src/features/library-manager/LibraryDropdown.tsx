// filepath: src/features/library-manager/LibraryDropdown.tsx

import { useState, useRef, useEffect } from 'react'
import { LuSettings2, LuRefreshCw } from 'react-icons/lu'
import { usePackageManager } from './usePackageManager'

interface LibraryDropdownProps {
  onOpenManagerModal?: () => void
}

export function LibraryDropdown({ onOpenManagerModal }: LibraryDropdownProps) {
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const { requiredPackages, isLoading, refreshPackages } = usePackageManager(false)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleToggle = () => {
    const nextState = !isOpen
    setIsOpen(nextState)
    if (nextState) {
      refreshPackages()
    }
  }

  const dropdownStyle: React.CSSProperties = {
    position: 'absolute',
    top: '100%',
    left: 0,
    marginTop: '4px',
    minWidth: '220px',
    width: 'max-content',
    backgroundColor: 'var(--color-surface-raised)',
    border: '1px solid var(--color-border)',
    borderRadius: 'var(--radius-sm)',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.2)',
    padding: '4px 0',
    zIndex: 100,
    display: 'flex',
    flexDirection: 'column',
  }

  const menuItemStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
    padding: '6px 12px',
    fontSize: '12px',
    color: 'var(--color-text-primary)',
    backgroundColor: 'transparent',
    border: 'none',
    width: '100%',
    textAlign: 'left',
    whiteSpace: 'nowrap',
  }

  return (
    <div ref={dropdownRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        onClick={handleToggle}
        className={`transition-colors duration-[120ms] cursor-pointer hover:bg-surface-raised ${
          isOpen ? 'text-text-primary bg-surface-raised' : 'text-text-secondary'
        }`}
        style={{
          padding: '4px 8px',
          borderRadius: 'var(--radius-xs)',
          fontSize: '12px',
          fontWeight: 500,
          border: 'none',
        }}
      >
        Library
      </button>

      {isOpen && (
        <div style={dropdownStyle}>
          {/* Header refresh option */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '4px 12px 6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--color-text-tertiary)',
              borderBottom: '1px solid var(--color-border)',
              marginBottom: '2px',
            }}
          >
            <span>REQUIRED ML PACKAGES</span>
            <button
              onClick={refreshPackages}
              disabled={isLoading}
              title="Refresh status"
              style={{
                background: 'none',
                border: 'none',
                cursor: isLoading ? 'not-allowed' : 'pointer',
                color: 'var(--color-text-tertiary)',
                display: 'flex',
                alignItems: 'center',
                padding: 0,
              }}
            >
              <LuRefreshCw
                size={12}
                style={{ animation: isLoading ? 'spin 1s linear infinite' : 'none' }}
              />
            </button>
          </div>

          {/* Package items list */}
          {isLoading && requiredPackages.length === 0 ? (
            <div
              style={{
                padding: '8px 12px',
                fontSize: '12px',
                color: 'var(--color-text-tertiary)',
                textAlign: 'center',
              }}
            >
              Memeriksa package...
            </div>
          ) : (
            requiredPackages.map((pkg) => {
              const isInstalled = pkg.status === 'installed'
              return (
                <div
                  key={pkg.name}
                  className="hover:bg-surface transition-colors duration-150"
                  style={menuItemStyle}
                >
                  <span style={{ fontWeight: 500 }}>{pkg.name}</span>
                  {isInstalled ? (
                    <span
                      style={{
                        fontSize: '12px',
                        color: 'var(--color-text-tertiary)',
                        fontFamily: 'monospace',
                      }}
                    >
                      {pkg.version ? `v${pkg.version}` : 'installed'}
                    </span>
                  ) : (
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 600,
                          color: 'var(--color-error)',
                        }}
                      >
                        Missing
                      </span>
                  )}
                </div>
              )
            })
          )}

          {/* Separator & Manage Packages Modal Button */}
          {onOpenManagerModal && (
            <>
              <div
                style={{
                  height: '1px',
                  backgroundColor: 'var(--color-border)',
                  margin: '4px 0',
                }}
              />
              <button
                className="hover:bg-surface transition-colors duration-150 cursor-pointer"
                style={{
                  ...menuItemStyle,
                  color: 'var(--color-primary)',
                  fontWeight: 500,
                }}
                onClick={() => {
                  setIsOpen(false)
                  onOpenManagerModal()
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LuSettings2 size={14} />
                  <span>Kelola Semua Package...</span>
                </div>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
