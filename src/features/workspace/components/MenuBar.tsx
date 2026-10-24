import { useState, useRef, useEffect } from 'react'
import { FileDropdown } from '../../navbar'
import { ViewDropdown } from '../../navbar'
import { LibraryDropdown } from '../../navbar'
import { MemoryDropdown } from '../../navbar'

interface MenuBarProps {
  onOpenSettings: () => void
  onOpenLibraryManager?: () => void
  onOpenAiMemory?: () => void
  onNewFile?: () => void
  onResetWorkspace?: () => void
  onToggleLeftPanel?: () => void
  onToggleRightPanel?: () => void
  onResetPanels?: () => void
  onToggleTokenBadge?: () => void
  isLeftPanelVisible?: boolean
  isRightPanelVisible?: boolean
  isTokenBadgeVisible?: boolean
}

export function MenuBar({
  onOpenSettings,
  onOpenLibraryManager,
  onNewFile,
  onResetWorkspace,
  onToggleLeftPanel,
  onToggleRightPanel,
  onResetPanels,
  onToggleTokenBadge,
  isLeftPanelVisible = true,
  isRightPanelVisible = true,
  isTokenBadgeVisible = true,
}: MenuBarProps) {
  const [activeMenu, setActiveMenu] = useState<'file' | 'view' | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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

  return (
    <div ref={menuRef} className="flex items-center gap-1 relative">
      {/* ── FILE MENU ── */}
      <div className="relative">
        <button
          className={menuButtonClass('file')}
          onClick={() => setActiveMenu(activeMenu === 'file' ? null : 'file')}
          onMouseEnter={() => activeMenu && setActiveMenu('file')}
        >
          File
        </button>

        {activeMenu === 'file' && (
          <FileDropdown
            onNewFile={onNewFile}
            onResetWorkspace={onResetWorkspace}
            onOpenSettings={onOpenSettings}
            onClose={closeMenu}
          />
        )}
      </div>

      {/* ── VIEW MENU ── */}
      <div className="relative">
        <button
          className={menuButtonClass('view')}
          onClick={() => setActiveMenu(activeMenu === 'view' ? null : 'view')}
          onMouseEnter={() => activeMenu && setActiveMenu('view')}
        >
          View
        </button>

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

      {/* ── LIBRARY MENU ── */}
      <LibraryDropdown onOpenManagerModal={onOpenLibraryManager} />
      <MemoryDropdown />
    </div>
  )
}
