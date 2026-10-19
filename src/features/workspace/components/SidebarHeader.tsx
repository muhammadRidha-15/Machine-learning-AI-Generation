// filepath: src/features/workspace/components/SidebarHeader.tsx
import { LuFolder, LuTable, LuFilePlus, LuPanelLeftClose, LuLayers } from 'react-icons/lu'
import { FaRegChartBar } from 'react-icons/fa'
import type { ActivityBarTab } from './ActivityBar'

interface SidebarHeaderProps {
  activeTab: ActivityBarTab
  onNewFile: () => void
  onToggleLeftPanel: () => void
}

export function SidebarHeader({
  activeTab,
  onNewFile,
  onToggleLeftPanel,
}: SidebarHeaderProps) {
  const getHeaderInfo = () => {
    switch (activeTab) {
      case 'files':
        return {
          icon: <LuFolder style={{ fontSize: '14px', color: 'var(--color-primary)' }} />,
          title: 'Files',
        }
      case 'pipeline':
        return {
          icon: <LuLayers style={{ fontSize: '14px', color: 'var(--color-primary)' }} />,
          title: 'Step Cards',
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
            fontSize: '12px',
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
            className="text-text-secondary hover:bg-surface-raised hover:text-text-primary transition-colors duration-150 cursor-pointer"
            style={{
              padding: '4px',
              borderRadius: 'var(--radius-xs)',
              border: 'none',
              backgroundColor: 'transparent',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <LuFilePlus style={{ fontSize: '14px' }} />
          </button>
        )}
        <button
          onClick={onToggleLeftPanel}
          title="Tutup Panel Kiri"
          className="text-text-secondary hover:bg-surface-raised hover:text-text-primary transition-colors duration-150 cursor-pointer"
          style={{
            padding: '4px',
            borderRadius: 'var(--radius-xs)',
            border: 'none',
            backgroundColor: 'transparent',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <LuPanelLeftClose style={{ fontSize: '14px' }} />
        </button>
      </div>
    </div>
  )
}
