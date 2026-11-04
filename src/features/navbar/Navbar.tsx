import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '../../shared/components/ui/Button'
import { FileDropdown } from './FileDropdown'
import { LibraryDropdown } from './LibraryDropdown'
import { MemoryDropdown } from './MemoryDropdown'
import { ViewDropdown } from './ViewDropdown'

export interface NavbarProps {
  onOpenSettings: () => void
  onOpenLibraryManager?: () => void
  onNewFile?: () => void
  onOpenProject?: () => void
  onSaveProject?: () => void
  onSaveProjectAs?: () => void
  onResetWorkspace?: () => void
  autoSaveEnabled?: boolean
  autoSaveStatus?: string
  onAutoSaveChange?: (enabled: boolean) => void
  onToggleLeftPanel?: () => void
  onToggleRightPanel?: () => void
  onResetPanels?: () => void
  onToggleTokenBadge?: () => void
  isLeftPanelVisible?: boolean
  isRightPanelVisible?: boolean
  isTokenBadgeVisible?: boolean
}

export function Navbar({
  onOpenSettings,
  onOpenLibraryManager,
  onNewFile,
  onOpenProject,
  onSaveProject,
  onSaveProjectAs,
  onResetWorkspace,
  autoSaveEnabled,
  autoSaveStatus,
  onAutoSaveChange,
  onToggleLeftPanel,
  onToggleRightPanel,
  onResetPanels,
  onToggleTokenBadge,
  isLeftPanelVisible = true,
  isRightPanelVisible = true,
  isTokenBadgeVisible = true,
}: NavbarProps) {
  const [activeMenu, setActiveMenu] = useState<'file' | 'view' | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const fileTriggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setActiveMenu(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const menuButtonClass = (menuName: 'file' | 'view') =>
    `py-1 px-2 rounded-xs text-xs font-medium border-none cursor-pointer transition-colors duration-[120ms] hover:bg-surface-raised ${
      activeMenu === menuName ? 'text-text-primary bg-surface-raised' : 'text-text-secondary'
    }`
  const closeMenu = () => setActiveMenu(null)
  const handleFileDisclosureKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    closeMenu()
    fileTriggerRef.current?.focus()
  }

  return (
    <div ref={menuRef} className="relative flex items-center gap-1">
      <div className="relative" data-testid="navbar-file-menu" onMouseLeave={closeMenu} onKeyDown={handleFileDisclosureKeyDown}>
        <Button ref={fileTriggerRef} variant="ghost" size="sm" className={menuButtonClass('file')} aria-controls={activeMenu === 'file' ? 'file-actions' : undefined} aria-expanded={activeMenu === 'file'} onClick={() => setActiveMenu(activeMenu === 'file' ? null : 'file')} onMouseEnter={() => setActiveMenu('file')}>
          File
        </Button>
        {activeMenu === 'file' && <FileDropdown onNewFile={onNewFile} onOpenProject={onOpenProject} onSaveProject={onSaveProject} onSaveProjectAs={onSaveProjectAs} onResetWorkspace={onResetWorkspace} autoSaveEnabled={autoSaveEnabled} autoSaveStatus={autoSaveStatus} onAutoSaveChange={onAutoSaveChange} onOpenSettings={onOpenSettings} onClose={closeMenu} />}
      </div>
      <div className="relative" data-testid="navbar-view-menu" onMouseLeave={closeMenu}>
        <Button variant="ghost" size="sm" className={menuButtonClass('view')} onClick={() => setActiveMenu(activeMenu === 'view' ? null : 'view')} onMouseEnter={() => setActiveMenu('view')}>
          View
        </Button>
        {activeMenu === 'view' && (
          <ViewDropdown
            onToggleLeftPanel={onToggleLeftPanel}
            onToggleRightPanel={onToggleRightPanel}
            onToggleTokenBadge={onToggleTokenBadge}
            onResetPanels={onResetPanels}
            isLeftPanelVisible={isLeftPanelVisible}
            isRightPanelVisible={isRightPanelVisible}
            isTokenBadgeVisible={isTokenBadgeVisible}
            onClose={closeMenu}
          />
        )}
      </div>
      <LibraryDropdown onOpenManagerModal={onOpenLibraryManager} />
      <MemoryDropdown />
    </div>
  )
}
