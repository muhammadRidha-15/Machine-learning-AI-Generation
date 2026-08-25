// filepath: src/shared/components/SidebarHeader.tsx
import { LuFolder, LuTable, LuFilePlus, LuRotateCcw, LuPanelLeftClose } from 'react-icons/lu'
import { FaRegChartBar } from 'react-icons/fa'
import type { ActivityBarTab } from './ActivityBar'

interface SidebarHeaderProps {
  activeTab: ActivityBarTab
  onNewFile: () => void
  onResetWorkspace: () => void
  onToggleLeftPanel: () => void
}

export function SidebarHeader({
  activeTab,
  onNewFile,
  onResetWorkspace,
  onToggleLeftPanel,
}: SidebarHeaderProps) {
  const getHeaderInfo = () => {
    switch (activeTab) {
      case 'files':
        return {
          icon: <LuFolder style={{ fontSize: '14px', color: 'var(--color-primary)' }} />,
          title: 'Files',
        }
      case 'preview':
        return {
          icon: <LuTable style={{ fontSize: '14px', color: 'var(--color-primary)' }} />,
          title: 'Data Preview',
        }
      case 'graphic':
        return {
          icon: <FaRegChartBar style={{ fontSize: '14px', color: 'var(--color-primary)' }} />,
          title: 'Graphic View',
        }
    }
  }

  const { icon, title } = getHeaderInfo()

  return (
    <div
      style={{
        height: '36px',
        padding: '0 12px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-surface)',
        userSelect: 'none',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {icon}
        <span
          style={{
            fontSize: '11px',
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: 'var(--color-text-secondary)',
          }}
        >
          {title}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        {activeTab === 'files' && (
          <button
            onClick={onNewFile}
            title="Upload File CSV"
            style={{
              padding: '4px',
              borderRadius: '4px',
              border: 'none',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
              e.currentTarget.style.color = 'var(--color-text-primary)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent'
              e.currentTarget.style.color = 'var(--color-text-secondary)'
            }}
          >
            <LuFilePlus style={{ fontSize: '14px' }} />
          </button>
        )}
        <button
          onClick={onResetWorkspace}
          title="Reset Workspace"
          style={{
            padding: '4px',
            borderRadius: '4px',
            border: 'none',
            backgroundColor: 'transparent',
            color: 'var(--color-text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
            e.currentTarget.style.color = 'var(--color-error)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.color = 'var(--color-text-secondary)'
          }}
        >
          <LuRotateCcw style={{ fontSize: '13px' }} />
        </button>
        <button
          onClick={onToggleLeftPanel}
          title="Tutup Panel Kiri"
          style={{
            padding: '4px',
            borderRadius: '4px',
            border: 'none',
            backgroundColor: 'transparent',
            color: 'var(--color-text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
            e.currentTarget.style.color = 'var(--color-text-primary)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.color = 'var(--color-text-secondary)'
          }}
        >
          <LuPanelLeftClose style={{ fontSize: '14px' }} />
        </button>
      </div>
    </div>
  )
}
