// filepath: src/features/settings/components/SettingsModal.tsx

import { useState, useEffect } from 'react'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { LuSettings } from 'react-icons/lu'
import { Modal } from '../../../shared/components/ui/Modal'
import { useMediaQuery } from '../../../shared/hooks/useMediaQuery'
import { MemorySettingsSection } from './MemorySettingsSection'
import { ProviderTabPanel } from './ProviderTabPanel'
import { PROVIDERS } from '../providers.config'
import { ProviderId } from '../settings.types'

interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void
}

export function SettingsModal({ isOpen, onClose, onSaved }: SettingsModalProps) {
  const [selectedTab, setSelectedTab] = useState<ProviderId>('9router')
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
        const match = PROVIDERS.find((p) => p.id === active)
        if (match) setSelectedTab(match.id)
      }
    } catch {
      setActiveProviderId('9router')
    }
  }

  if (!isOpen) return null

  const activeMeta = PROVIDERS.find((p) => p.id === selectedTab) || PROVIDERS[0]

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
          <div className="mb-2">
            <span className="block text-xs font-semibold text-text-secondary uppercase tracking-wider px-2 mb-2">
              Pilih AI Provider:
            </span>
            <div className={`flex gap-1 ${isCompact ? 'flex-row flex-wrap' : 'flex-col'}`}>
              {PROVIDERS.map((provider) => {
                const isSelected = selectedTab === provider.id
                const isActive = activeProviderId === provider.id
                return (
                  <button
                    key={provider.id}
                    type="button"
                    onClick={() => setSelectedTab(provider.id)}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors cursor-pointer border-none ${
                      isSelected
                        ? 'bg-surface font-semibold text-primary shadow-sm'
                        : 'bg-transparent font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                    }`}
                  >
                    <span>{provider.label}</span>
                    {isActive && (
                      <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </nav>

        {/* Right content pane */}
        <div className="flex-1 overflow-y-auto min-h-0 p-6 flex flex-col gap-5">
          <ProviderTabPanel
            key={activeMeta.id}
            meta={activeMeta}
            activeProviderId={activeProviderId}
            onActiveProviderChanged={(newActiveId) => {
              setActiveProviderId(newActiveId)
              onSaved()
            }}
          />

          <div className="border-t border-border pt-5 mt-2">
            <MemorySettingsSection />
          </div>
        </div>
      </div>
    </Modal.Root>
  )
}
