// filepath: src/shared/components/ActivityBar.tsx
import {
  LuFolder,
  LuTable,
  LuSparkles,
  LuPackage,
  LuSettings,
  LuLayers,
} from 'react-icons/lu'
import { FaRegChartBar } from 'react-icons/fa'

export type ActivityBarTab = 'files' | 'pipeline' | 'preview' | 'graphic'

interface ActivityBarProps {
  activeTab: ActivityBarTab
  isLeftOpen: boolean
  isRightOpen: boolean
  onSelectTab: (tab: ActivityBarTab) => void
  onToggleRight: () => void
  onOpenLibraryManager: () => void
  onOpenSettings: () => void
  plannedStepsCount?: number
  hasDataset?: boolean
}

export function ActivityBar({
  activeTab,
  isLeftOpen,
  isRightOpen,
  onSelectTab,
  onToggleRight,
  onOpenLibraryManager,
  onOpenSettings,
  plannedStepsCount = 0,
  hasDataset = false,
}: ActivityBarProps) {
  const tabs: { id: ActivityBarTab; title: string; icon: React.ReactNode; badge?: React.ReactNode }[] = [
    {
      id: 'files',
      title: 'Files',
      icon: <LuFolder style={{ fontSize: '18px' }} />,
      badge: hasDataset ? (
        <span
          style={{
            position: 'absolute',
            top: '6px',
            right: '6px',
            width: '6px',
            height: '6px',
            borderRadius: '9999px',
            backgroundColor: 'var(--color-primary)',
          }}
        />
      ) : undefined,
    },
    {
      id: 'pipeline',
      title: 'Step Cards',
      icon: <LuLayers style={{ fontSize: '18px' }} />,
      badge: plannedStepsCount > 0 ? (
        <span
          style={{
            position: 'absolute',
            top: '4px',
            right: '4px',
            backgroundColor: 'var(--color-primary)',
            color: 'var(--color-text-inverse)',
            fontSize: '9px',
            fontWeight: 700,
            borderRadius: '9999px',
            padding: '1px 4px',
            lineHeight: 1,
          }}
        >
          {plannedStepsCount}
        </span>
      ) : undefined,
    },
    {
      id: 'preview',
      title: 'Data Preview',
      icon: <LuTable style={{ fontSize: '18px' }} />,
      badge: hasDataset ? (
        <span
          style={{
            position: 'absolute',
            top: '6px',
            right: '6px',
            width: '6px',
            height: '6px',
            borderRadius: '9999px',
            backgroundColor: 'var(--color-success)',
          }}
        />
      ) : undefined,
    },
    {
      id: 'graphic',
      title: 'Graphic View',
      icon: <FaRegChartBar style={{ fontSize: '18px' }} />,
      badge: plannedStepsCount > 0 ? (
        <span
          style={{
            position: 'absolute',
            top: '4px',
            right: '4px',
            backgroundColor: 'var(--color-primary)',
            color: 'var(--color-text-inverse)',
            fontSize: '9px',
            fontWeight: 700,
            borderRadius: '9999px',
            padding: '1px 4px',
            lineHeight: 1,
          }}
        >
          {plannedStepsCount}
        </span>
      ) : undefined,
    },
  ]

  return (
    <aside
      style={{
        width: '48px',
        height: '100%',
        backgroundColor: 'var(--color-surface)',
        borderRight: '1px solid var(--color-border)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '8px 0',
        flexShrink: 0,
        zIndex: 20,
        userSelect: 'none',
      }}
    >
      {/* Top Group: Core Sidebar Views */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '100%', alignItems: 'center' }}>
        {tabs.map((tab) => {
          const isActive = isLeftOpen && activeTab === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              title={tab.title}
              style={{
                position: 'relative',
                width: '38px',
                height: '38px',
                borderRadius: '8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: 'none',
                backgroundColor: isActive ? 'var(--color-primary-subtle)' : 'transparent',
                color: isActive ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                cursor: 'pointer',
                transition: 'all 150ms ease',
              }}
              onMouseEnter={(e) => {
                if (!isActive) {
                  e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
                  e.currentTarget.style.color = 'var(--color-text-primary)'
                }
              }}
              onMouseLeave={(e) => {
                if (!isActive) {
                  e.currentTarget.style.backgroundColor = 'transparent'
                  e.currentTarget.style.color = 'var(--color-text-secondary)'
                }
              }}
            >
              {isActive && (
                <span
                  style={{
                    position: 'absolute',
                    left: '-5px',
                    top: '8px',
                    bottom: '8px',
                    width: '3px',
                    borderRadius: '0 2px 2px 0',
                    backgroundColor: 'var(--color-primary)',
                  }}
                />
              )}
              {tab.icon}
              {tab.badge}
            </button>
          )
        })}

        {/* AI Chat Assistant Toggle */}
        <button
          onClick={onToggleRight}
          title={isRightOpen ? 'Sembunyikan AI Chat' : 'Tampilkan AI Chat'}
          style={{
            position: 'relative',
            width: '38px',
            height: '38px',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'none',
            backgroundColor: isRightOpen ? 'var(--color-primary-subtle)' : 'transparent',
            color: isRightOpen ? 'var(--color-primary)' : 'var(--color-text-secondary)',
            cursor: 'pointer',
            transition: 'all 150ms ease',
          }}
          onMouseEnter={(e) => {
            if (!isRightOpen) {
              e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)'
              e.currentTarget.style.color = 'var(--color-text-primary)'
            }
          }}
          onMouseLeave={(e) => {
            if (!isRightOpen) {
              e.currentTarget.style.backgroundColor = 'transparent'
              e.currentTarget.style.color = 'var(--color-text-secondary)'
            }
          }}
        >
          <LuSparkles style={{ fontSize: '18px' }} />
        </button>
      </div>

      {/* Bottom Group: Utility Items */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '100%', alignItems: 'center' }}>
        {/* Library Manager */}
        <button
          onClick={onOpenLibraryManager}
          title="Library Manager (ML Packages)"
          style={{
            width: '38px',
            height: '38px',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'none',
            backgroundColor: 'transparent',
            color: 'var(--color-text-secondary)',
            cursor: 'pointer',
            transition: 'all 150ms ease',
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
          <LuPackage style={{ fontSize: '18px' }} />
        </button>

        {/* Settings */}
        <button
          onClick={onOpenSettings}
          title="Pengaturan Studio"
          style={{
            width: '38px',
            height: '38px',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 'none',
            backgroundColor: 'transparent',
            color: 'var(--color-text-secondary)',
            cursor: 'pointer',
            transition: 'all 150ms ease',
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
          <LuSettings style={{ fontSize: '18px' }} />
        </button>
      </div>
    </aside>
  )
}
