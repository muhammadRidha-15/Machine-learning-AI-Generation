import { useState, useRef, useEffect } from 'react'
import { IoMdSettings } from 'react-icons/io'
import { LuRotateCcw, LuPanelLeft, LuPanelRight, LuMaximize2, LuCheck, LuFilePlus } from 'react-icons/lu'
import { BiSolidZap } from 'react-icons/bi'
import { LibraryDropdown } from '../../features/library-manager'
import { AiMemoryDropdown } from '../../features/ai-memory'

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

  const menuButtonStyle = (menuName: 'file' | 'view'): React.CSSProperties => ({
    padding: '4px 8px',
    borderRadius: 'var(--radius-xs)',
    fontSize: '12px',
    fontWeight: 500,
    color: activeMenu === menuName ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
    backgroundColor: activeMenu === menuName ? 'var(--color-surface-raised)' : 'transparent',
    border: 'none',
    cursor: 'pointer',
    transition: 'background-color 120ms ease, color 120ms ease',
  })

  const dropdownStyle: React.CSSProperties = {
    position: 'absolute',
    top: '100%',
    left: 0,
    marginTop: '4px',
    minWidth: '200px',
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

  const menuItemBase = 'flex items-center justify-between gap-3 px-3 py-1.5 text-xs text-text-primary bg-transparent border-none w-full text-left whitespace-nowrap hover:bg-surface transition-colors duration-150 cursor-pointer'

  return (
    <div ref={menuRef} style={{ display: 'flex', alignItems: 'center', gap: '4px', position: 'relative' }}>
      {/* ── FILE MENU ── */}
      <div style={{ position: 'relative' }}>
        <button
          style={menuButtonStyle('file')}
          onClick={() => setActiveMenu(activeMenu === 'file' ? null : 'file')}
          onMouseEnter={() => activeMenu && setActiveMenu('file')}
        >
          File
        </button>

        {activeMenu === 'file' && (
          <div style={dropdownStyle}>
            {onNewFile && (
              <button
                className={menuItemBase}
                onClick={() => {
                  onNewFile()
                  setActiveMenu(null)
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LuFilePlus size={15} style={{ color: 'var(--color-text-secondary)' }} />
                  <span>File Baru (New File)</span>
                </div>
              </button>
            )}

            {onResetWorkspace && (
              <button
                className={menuItemBase}
                onClick={() => {
                  onResetWorkspace()
                  setActiveMenu(null)
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LuRotateCcw size={14} style={{ color: 'var(--color-text-secondary)' }} />
                  <span>Reset Workspace</span>
                </div>
              </button>
            )}

            <button
              className={menuItemBase}
              onClick={() => {
                onOpenSettings()
                setActiveMenu(null)
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <IoMdSettings size={15} style={{ color: '#6b7280' }} />
                <span>Pengaturan...</span>
              </div>
            </button>
          </div>
        )}
      </div>

      {/* ── VIEW MENU ── */}
      <div style={{ position: 'relative' }}>
        <button
          style={menuButtonStyle('view')}
          onClick={() => setActiveMenu(activeMenu === 'view' ? null : 'view')}
          onMouseEnter={() => activeMenu && setActiveMenu('view')}
        >
          View
        </button>

        {activeMenu === 'view' && (
          <div style={dropdownStyle}>
            {onToggleLeftPanel && (
              <button
                className={menuItemBase}
                onClick={() => {
                  onToggleLeftPanel()
                  setActiveMenu(null)
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LuPanelLeft size={14} style={{ color: 'var(--color-text-secondary)' }} />
                  <span>Panel Data</span>
                </div>
                {isLeftPanelVisible ? (
                  <LuCheck size={14} style={{ color: 'var(--color-primary)' }} />
                ) : (
                  <span style={{ width: '14px' }} />
                )}
              </button>
            )}

            {onToggleRightPanel && (
              <button
                className={menuItemBase}
                onClick={() => {
                  onToggleRightPanel()
                  setActiveMenu(null)
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LuPanelRight size={14} style={{ color: 'var(--color-text-secondary)' }} />
                  <span>Panel AI Chat</span>
                </div>
                {isRightPanelVisible ? (
                  <LuCheck size={14} style={{ color: 'var(--color-primary)' }} />
                ) : (
                  <span style={{ width: '14px' }} />
                )}
              </button>
            )}

            {onToggleTokenBadge && (
              <button
                className={menuItemBase}
                onClick={() => {
                  onToggleTokenBadge()
                  setActiveMenu(null)
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <BiSolidZap size={14} style={{ color: '#eab308' }} />
                  <span>Penggunaan Token</span>
                </div>
                {isTokenBadgeVisible ? (
                  <LuCheck size={14} style={{ color: 'var(--color-primary)' }} />
                ) : (
                  <span style={{ width: '14px' }} />
                )}
              </button>
            )}

            {onResetPanels && (
              <button
                className={menuItemBase}
                onClick={() => {
                  onResetPanels()
                  setActiveMenu(null)
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LuMaximize2 size={14} style={{ color: 'var(--color-text-secondary)' }} />
                  <span>Reset Ukuran Panel</span>
                </div>
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── LIBRARY MENU ── */}
      <LibraryDropdown onOpenManagerModal={onOpenLibraryManager} />
      <AiMemoryDropdown />
    </div>
  )
}
