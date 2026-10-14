// filepath: src/features/settings/components/SettingsModal.tsx

import { useState, useEffect, useId } from 'react'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { LuSettings, LuX } from 'react-icons/lu'
import { useFocusTrap } from '../../../shared/hooks/useFocusTrap'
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
  const titleId = useId()

  const dialogRef = useFocusTrap<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape: true,
  })

  useEffect(() => {
    if (isOpen) {
      loadActiveProvider()
    }
  }, [isOpen])

  async function loadActiveProvider() {
    try {
      const active = await tauriInvoke<string>('cmd_get_active_provider')
      if (active) {
        setActiveProviderId(active)
        const match = PROVIDERS.find((p) => p.id === active)
        if (match) {
          setSelectedTab(match.id)
        }
      }
    } catch {
      setActiveProviderId('9router')
    }
  }

  if (!isOpen) return null

  const activeMeta = PROVIDERS.find((p) => p.id === selectedTab) || PROVIDERS[0]

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
        padding: '16px',
      }}
    >
      {/* Backdrop overlay */}
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          backdropFilter: 'blur(4px)',
        }}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          maxWidth: '680px',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
          overflow: 'hidden',
          outline: 'none',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 24px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--color-surface)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <LuSettings size={20} color="var(--color-primary)" />
            <h2 id={titleId} style={{ fontSize: '18px', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
              Pengaturan AI Provider & Memory
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Tutup pengaturan"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-tertiary)',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <LuX size={20} />
          </button>
        </div>

        {/* Content */}
        <div
          style={{
            padding: '24px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
          }}
        >
          {/* Provider Selector Tabs */}
          <div>
            <label
              style={{
                display: 'block',
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--color-text-secondary)',
                marginBottom: '8px',
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
              }}
            >
              Pilih AI Provider:
            </label>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '8px',
                padding: '4px',
                backgroundColor: 'var(--color-surface-raised)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
              }}
            >
              {PROVIDERS.map((provider) => {
                const isSelected = selectedTab === provider.id
                const isCurrentlyActive = activeProviderId === provider.id
                return (
                  <button
                    key={provider.id}
                    onClick={() => setSelectedTab(provider.id)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: 'none',
                      backgroundColor: isSelected ? 'var(--color-surface)' : 'transparent',
                      color: isSelected ? 'var(--color-primary)' : 'var(--color-text-secondary)',
                      fontWeight: isSelected ? 600 : 500,
                      fontSize: '14px',
                      cursor: 'pointer',
                      boxShadow: isSelected ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span>{provider.label}</span>
                    {isCurrentlyActive && (
                      <span
                        style={{
                          width: '6px',
                          height: '6px',
                          borderRadius: '50%',
                          backgroundColor: 'var(--color-primary)',
                        }}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Active Provider Panel */}
          <ProviderTabPanel
            key={activeMeta.id}
            meta={activeMeta}
            activeProviderId={activeProviderId}
            onActiveProviderChanged={(newActiveId) => {
              setActiveProviderId(newActiveId)
              onSaved()
            }}
          />

          {/* Section Phase 5: Memory & Self Learning */}
          <div style={{ marginTop: '8px', borderTop: '1px solid var(--color-border)', paddingTop: '20px' }}>
            <MemorySettingsSection />
          </div>
        </div>

        {/* Footer Actions */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'flex-end',
            backgroundColor: 'var(--color-surface)',
          }}
        >
          <button
            onClick={onClose}
            style={{
              padding: '8px 20px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              backgroundColor: 'transparent',
              color: 'var(--color-text-secondary)',
              fontSize: '14px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  )
}
