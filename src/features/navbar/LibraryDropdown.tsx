import { useState, useRef, useEffect } from 'react'
import { LuSettings2, LuRefreshCw } from 'react-icons/lu'
import { Button } from '../../shared/components/ui/Button'
import { usePackageManager } from '../library-manager/usePackageManager'

export interface LibraryDropdownProps {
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

  const openDropdown = () => {
    if (isOpen) return

    setIsOpen(true)
    refreshPackages()
  }

  const handleToggle = () => {
    if (isOpen) {
      setIsOpen(false)
      return
    }

    openDropdown()
  }

  return (
    <div
      ref={dropdownRef}
      className="relative inline-block"
      data-testid="navbar-library-menu"
      onMouseLeave={() => setIsOpen(false)}
    >
      <Button
        variant="ghost"
        size="sm"
        onClick={handleToggle}
        onMouseEnter={openDropdown}
        className={`py-1 px-2 rounded-xs text-xs font-medium hover:bg-surface-raised ${
          isOpen ? 'text-text-primary bg-surface-raised' : 'text-text-secondary'
        }`}
      >
        Library
      </Button>

      {isOpen && (
        <div className="absolute top-full left-0 mt-1 min-w-[220px] w-max bg-surface-raised border border-border rounded-sm shadow-[0_8px_24px_rgba(0,0,0,0.2)] py-1 flex flex-col z-[100] before:content-[''] before:absolute before:-top-1.5 before:left-0 before:right-0 before:h-1.5">
          {/* Header */}
          <div className="flex items-center justify-between px-3 pt-1 pb-1.5 text-xs font-semibold text-text-tertiary border-b border-border mb-0.5">
            <span>REQUIRED ML PACKAGES</span>
            <Button
              variant="ghost"
              size="xs"
              onClick={refreshPackages}
              disabled={isLoading}
              title="Refresh status"
              aria-label="Refresh package status"
              className="p-0 text-text-tertiary"
            >
              <LuRefreshCw
                size={12}
                className={isLoading ? 'animate-spin' : ''}
              />
            </Button>
          </div>

          {/* Package list */}
          {isLoading && requiredPackages.length === 0 ? (
            <div className="py-2 px-3 text-xs text-text-tertiary text-center">
              Memeriksa package...
            </div>
          ) : (
            requiredPackages.map((pkg) => (
              <div
                key={pkg.name}
                className="flex items-center justify-between gap-4 px-3 py-1.5 text-xs hover:bg-surface transition-colors duration-150"
              >
                <span className="font-medium">{pkg.name}</span>
                {pkg.status === 'installed' ? (
                  <span className="text-xs text-text-tertiary font-mono">
                    {pkg.version ? `v${pkg.version}` : 'installed'}
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-error">Missing</span>
                )}
              </div>
            ))
          )}

          {/* Manage all */}
          {onOpenManagerModal && (
            <>
              <div className="h-px bg-border my-1" />
              <Button
                variant="ghost"
                size="sm"
                className="flex items-center justify-between gap-4 px-3 py-1.5 text-xs text-primary font-medium hover:bg-surface w-full text-left whitespace-nowrap"
                onClick={() => {
                  setIsOpen(false)
                  onOpenManagerModal()
                }}
              >
                <div className="flex items-center gap-2">
                  <LuSettings2 size={14} />
                  <span>Kelola Semua Package...</span>
                </div>
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
