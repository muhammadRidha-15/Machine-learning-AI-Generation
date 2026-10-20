// filepath: src/features/settings/components/SettingsModal.tsx

import { useState, useEffect } from 'react'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { LuSettings } from 'react-icons/lu'
import { Modal } from '../../../shared/components/ui/Modal'
import { useMediaQuery } from '../../../shared/hooks/useMediaQuery'
import { MemorySettingsSection } from './MemorySettingsSection'
import { ProviderTabPanel } from './ProviderTabPanel'
import { PROVIDERS } from '../providers.config'
import { TabId, TAB_HEADERS } from '../settings.types'

interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void
}

const SETTINGS_TABS: Array<{ id: TabId; label: string }> = [
  { id: 'provider', label: 'Provider' },
  { id: 'memory', label: 'Memory' },
  { id: 'library', label: 'Library' },
]

export function SettingsModal({ isOpen, onClose, onSaved }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<TabId>('provider')
  const [activeProviderId, setActiveProviderId] = useState<string>('9router')

  const isCompact = useMediaQuery('(max-width: 999px), (max-height: 639px)')

  useEffect(() => {
    if (isOpen) loadActiveProvider()
  }, [isOpen])

  async function loadActiveProvider() {
    try {
      const active = await tauriInvoke<string>('cmd_get_active_provider')
      if (active) {
        setActiveProviderId(active)
      }
    } catch {
      setActiveProviderId('9router')
    }
  }

  if (!isOpen) return null

  const activeMeta = PROVIDERS.find((p) => p.id === activeProviderId) || PROVIDERS[0]

  return (
    <Modal.Root
      isOpen={isOpen}
      onClose={onClose}
      size="full"
      titleId="settings-modal-title"
      className="max-w-[1000px] h-[85vh] max-h-[calc(100vh-2rem)]"
    >
      {/* Static header */}
      <Modal.Header className="shrink-0 bg-surface">
        <div className="flex items-center gap-2">
          <LuSettings size={20} className="text-primary" />
          <Modal.Title
            id="settings-modal-title"
            className="text-lg font-semibold"
          >
            Pengaturan
          </Modal.Title>
        </div>
        <Modal.CloseButton aria-label="Tutup" />
      </Modal.Header>

      {/* Body: 2-column desktop / stacked responsive */}
      <div className={`flex min-h-0 flex-1 ${isCompact ? 'flex-col' : 'flex-row'}`}>
        {/* Left nav pane */}
        <nav
          className={`overflow-y-auto min-h-0 border-border bg-surface-raised/50 ${
            isCompact
              ? 'border-b px-4 py-3 shrink-0'
              : 'w-[220px] shrink-0 border-r px-3 py-4'
          }`}
        >
          <div
            role="tablist"
            aria-orientation={isCompact ? 'horizontal' : 'vertical'}
            className={`flex gap-1 ${isCompact ? 'flex-row flex-wrap' : 'flex-col'}`}
          >
            {SETTINGS_TABS.map((tab) => {
              const isSelected = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={isSelected}
                  aria-controls={`tabpanel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center rounded-lg px-3 py-2 text-sm transition-colors cursor-pointer border-none text-left ${
                    isSelected
                      ? 'bg-surface font-semibold text-primary shadow-sm'
                      : 'bg-transparent font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                  }`}
                >
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>
        </nav>

        {/* Right content pane */}
        <div className="flex-1 overflow-y-auto min-h-0 p-6 flex flex-col gap-5">
          {/* Dynamic content header */}
          <div className="border-b border-border pb-4 shrink-0">
            <h2 className="text-base font-semibold text-text-primary">
              {TAB_HEADERS[activeTab].title}
            </h2>
            <p className="text-xs text-text-secondary mt-1">
              {TAB_HEADERS[activeTab].description}
            </p>
          </div>

          {/* Provider tabpanel */}
          <div
            role="tabpanel"
            tabIndex={0}
            id="tabpanel-provider"
            aria-labelledby="tab-provider"
            hidden={activeTab !== 'provider'}
            style={activeTab !== 'provider' ? { display: 'none' } : undefined}
            className={`overflow-y-auto flex-1 min-h-0 flex flex-col gap-5 ${
              activeTab !== 'provider' ? 'hidden' : ''
            }`}
          >
            <ProviderTabPanel
              meta={activeMeta}
              activeProviderId={activeProviderId}
              onActiveProviderChanged={(newActiveId) => {
                setActiveProviderId(newActiveId)
                onSaved()
              }}
            />
          </div>

          {/* Memory tabpanel */}
          <div
            role="tabpanel"
            tabIndex={0}
            id="tabpanel-memory"
            aria-labelledby="tab-memory"
            hidden={activeTab !== 'memory'}
            style={activeTab !== 'memory' ? { display: 'none' } : undefined}
            className={`overflow-y-auto flex-1 min-h-0 flex flex-col gap-5 ${
              activeTab !== 'memory' ? 'hidden' : ''
            }`}
          >
            <MemorySettingsSection />
          </div>

          {/* Library tabpanel placeholder */}
          <div
            role="tabpanel"
            tabIndex={0}
            id="tabpanel-library"
            aria-labelledby="tab-library"
            hidden={activeTab !== 'library'}
            style={activeTab !== 'library' ? { display: 'none' } : undefined}
            className={`overflow-y-auto flex-1 min-h-0 flex flex-col gap-5 ${
              activeTab !== 'library' ? 'hidden' : ''
            }`}
          >
            <div className="flex flex-col items-center justify-center py-12 text-center text-text-secondary">
              <p className="text-sm">Manajemen pustaka lokal dan dependensi paket.</p>
            </div>
          </div>
        </div>
      </div>
    </Modal.Root>
  )
}
