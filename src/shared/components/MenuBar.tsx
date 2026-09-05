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
    padding: '4px 10px',
    borderRadius: '4px',
    fontSize: '13px',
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
    borderRadius: '6px',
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
    gap: '12px',
    padding: '6px 12px',
    fontSize: '13px',
    color: 'var(--color-text-primary)',
    backgroundColor: 'transparent',
    border: 'none',
    width: '100%',
    textAlign: 'left',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  }

  return (
    <div ref={menuRef} style={{ display: 'flex', alignItems: 'center', gap: '2px', position: 'relative' }}>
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
                style={menuItemStyle}
                onClick={() => {
                  onNewFile()
                  setActiveMenu(null)
                }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LuFilePlus size={15} style={{ color: 'var(--color-text-secondary)' }} />
                  <span>File Baru (New File)</span>
                </div>
              </button>
            )}

            {onResetWorkspace && (
              <button
                style={menuItemStyle}
                onClick={() => {
                  onResetWorkspace()
                  setActiveMenu(null)
                }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <LuRotateCcw size={14} style={{ color: 'var(--color-text-secondary)' }} />
                  <span>Reset Workspace</span>
                </div>
              </button>
            )}

            <button
              style={menuItemStyle}
              onClick={() => {
                onOpenSettings()
                setActiveMenu(null)
              }}
              onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
              onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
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
                style={menuItemStyle}
                onClick={() => {
                  onToggleLeftPanel()
                  setActiveMenu(null)
                }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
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
                style={menuItemStyle}
                onClick={() => {
                  onToggleRightPanel()
                  setActiveMenu(null)
                }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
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
                style={menuItemStyle}
                onClick={() => {
                  onToggleTokenBadge()
                  setActiveMenu(null)
                }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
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
                style={menuItemStyle}
                onClick={() => {
                  onResetPanels()
                  setActiveMenu(null)
                }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--color-surface)')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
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
