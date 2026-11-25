// filepath: src/features/settings/components/SettingsModal.tsx

import { useState, useEffect, useRef, useCallback } from 'react'
import { LuSettings } from 'react-icons/lu'
import { Modal } from '../../../shared/components/ui/Modal'
import { useMediaQuery } from '../../../shared/hooks/useMediaQuery'
import { MemorySettingsSection } from './memory/MemorySettingsSection'
import { ProviderTabPanel } from './provider/ProviderTabPanel'
import { LibrarySettingsSection } from './library/LibrarySettingsSection'
import { SystemSettingsSection } from './SystemSettingsSection'
import { SettingsFooter } from './SettingsFooter'
import { DiscardChangesModal } from './DiscardChangesModal'
import { PROVIDERS } from '../providers.config'
import { TabId, TAB_HEADERS, SettingsPanelHandle } from '../settings.types'
import { providerApi } from '../services/providerApi'
import { usePipelineStore } from '../../../stores/pipeline'
import { DatasetAccessSettingsSection } from '../../dataset-access'

interface SettingsModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void | Promise<void>
}

const SETTINGS_TABS: Array<{ id: TabId; label: string }> = [
  { id: 'provider', label: 'Provider' },
  { id: 'project', label: 'Proyek' },
  { id: 'memory', label: 'Memory' },
  { id: 'library', label: 'Library' },
  { id: 'system', label: 'Sistem' },
]

const TAB_ORDER: TabId[] = ['provider', 'project', 'memory', 'library', 'system']

export function SettingsModal({ isOpen, onClose, onSaved }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<TabId>('provider')
  const [activeProviderId, setActiveProviderId] = useState<string>('9router')
  const [isSaving, setIsSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)

  const [panelDirtyState, setPanelDirtyState] = useState<Record<TabId, boolean>>({
    provider: false,
    project: false,
    memory: false,
    library: false,
    system: false,
  })

  const panelRefs = useRef<Map<TabId, SettingsPanelHandle>>(new Map())
  const lastDismissTriggerRef = useRef<HTMLElement | null>(null)
  const activeTabButtonRef = useRef<HTMLButtonElement | null>(null)

  const isCompact = useMediaQuery('(max-width: 999px), (max-height: 639px)')

  const isAnyDirty = Object.values(panelDirtyState).some(Boolean)

  const handleDirtyChange = useCallback((tabId: TabId, isDirty: boolean) => {
    setPanelDirtyState((prev) => {
      if (prev[tabId] === isDirty) return prev
      return { ...prev, [tabId]: isDirty }
    })
  }, [])

  const registerPanel = useCallback(
    (tabId: TabId) => (handle: SettingsPanelHandle | null) => {
      if (handle) {
        panelRefs.current.set(tabId, handle)
      } else {
        panelRefs.current.delete(tabId)
      }
    },
    []
  )

  useEffect(() => {
    if (isOpen) {
      loadActiveProvider()
      setErrorMessage(null)
      setIsSaving(false)
      setShowDiscardConfirm(false)
      lastDismissTriggerRef.current = null
    }
  }, [isOpen])

  async function loadActiveProvider() {
    try {
      const active = await providerApi.getActiveProvider()
      if (active) {
        setActiveProviderId(active)
      }
    } catch {
      setActiveProviderId('9router')
    }
  }

  const handleDismissAttempt = useCallback(
    (trigger?: HTMLElement | null) => {
      if (isSaving) return

      if (isAnyDirty) {
        lastDismissTriggerRef.current =
          trigger ?? (document.activeElement as HTMLElement) ?? null
        setShowDiscardConfirm(true)
        return
      }

      onClose()
    },
    [isSaving, isAnyDirty, onClose]
  )

  const handleContinueEditing = useCallback(() => {
    setShowDiscardConfirm(false)
    const restore = () => {
      const trigger = lastDismissTriggerRef.current
      if (trigger && typeof trigger.focus === 'function' && document.body.contains(trigger)) {
        trigger.focus()
      } else {
        const activeTabEl = document.getElementById(`tab-${activeTab}`)
        activeTabEl?.focus()
      }
    }
    restore()
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(restore)
    }
  }, [activeTab])

  const handleDiscardChanges = useCallback(() => {
    setShowDiscardConfirm(false)
    setPanelDirtyState({
      provider: false,
      project: false,
      memory: false,
      library: false,
      system: false,
    })
    setErrorMessage(null)
    onClose()
  }, [onClose])

  const handleSave = useCallback(async () => {
    if (!isAnyDirty || isSaving) return

    setIsSaving(true)
    setErrorMessage(null)

    const dirtyTabs = TAB_ORDER.filter((tabId) => panelDirtyState[tabId])

    // Phase 1 (Validation Phase): iterate sequentially across dirty panels
    for (const tabId of dirtyTabs) {
      const panel = panelRefs.current.get(tabId)
      if (!panel) continue

      try {
        const valResult = await panel.validate()
        if (!valResult.valid) {
          setActiveTab(tabId)
          setErrorMessage(valResult.error || 'Validasi gagal')
          setIsSaving(false)
          return
        }
      } catch (err) {
        setActiveTab(tabId)
        setErrorMessage(err instanceof Error ? err.message : String(err))
        setIsSaving(false)
        return
      }
    }

    // Phase 2 (Persistence Phase): execute sequentially after all pass Phase 1
    for (const tabId of dirtyTabs) {
      const panel = panelRefs.current.get(tabId)
      if (!panel) continue

      try {
        const saveResult = await panel.save()
        if (!saveResult.success) {
          setActiveTab(tabId)
          setErrorMessage(saveResult.error || 'Gagal menyimpan perubahan')
          setIsSaving(false)
          return
        }
      } catch (err) {
        setActiveTab(tabId)
        setErrorMessage(err instanceof Error ? err.message : String(err))
        setIsSaving(false)
        return
      }
    }

    // Post-Save Execution: await external onSaved callback and close
    try {
      await onSaved()
      setIsSaving(false)
      onClose()
    } catch (err) {
      setIsSaving(false)
      setErrorMessage(err instanceof Error ? err.message : String(err))
    }
  }, [isAnyDirty, isSaving, panelDirtyState, onSaved, onClose])

  // Keyboard shortcut: Ctrl+S / Cmd+S
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault()
        if (isAnyDirty && !isSaving && !showDiscardConfirm) {
          handleSave()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isAnyDirty, isSaving, showDiscardConfirm, handleSave])

  const handleTabClick = (tabId: TabId) => {
    setActiveTab(tabId)
    setErrorMessage(null)
  }

  const handleContentInteraction = () => {
    if (errorMessage) {
      setErrorMessage(null)
    }
  }

  const pipelineStore = usePipelineStore()
  const isPatchModalOpen = Boolean(pipelineStore?.isPatchModalOpen)
  const pendingPatches = pipelineStore?.pendingPatches ?? []
  const isPatchReviewActive = isPatchModalOpen && pendingPatches.length > 0

  if (!isOpen) return null

  const activeMeta = PROVIDERS.find((p) => p.id === activeProviderId) || PROVIDERS[0]

  return (
    <>
      <Modal.Root
        isOpen={isOpen}
        onClose={() => handleDismissAttempt()}
        closeOnBackdropClick={!isSaving}
        closeOnEscape={!isSaving}
        initialFocusRef={activeTabButtonRef}
        paused={showDiscardConfirm || isPatchReviewActive}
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
          <Modal.CloseButton
            disabled={isSaving}
            aria-label="Tutup"
            onClick={(e) => handleDismissAttempt(e.currentTarget)}
          />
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
                    ref={isSelected ? activeTabButtonRef : undefined}
                    id={`tab-${tab.id}`}
                    role="tab"
                    type="button"
                    aria-selected={isSelected}
                    aria-controls={`tabpanel-${tab.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => handleTabClick(tab.id)}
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
          <div
            className="flex-1 overflow-y-auto min-h-0 p-6 flex flex-col gap-5"
            onChange={handleContentInteraction}
            onInput={handleContentInteraction}
          >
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
                ref={registerPanel('provider')}
                meta={activeMeta}
                activeProviderId={activeProviderId}
                onActiveProviderChanged={(newActiveId) => {
                  setActiveProviderId(newActiveId)
                }}
                onDirtyChange={(isDirty) => handleDirtyChange('provider', isDirty)}
              />
            </div>

            {/* Project tabpanel */}
            <div
              role="tabpanel"
              tabIndex={0}
              id="tabpanel-project"
              aria-labelledby="tab-project"
              hidden={activeTab !== 'project'}
              style={activeTab !== 'project' ? { display: 'none' } : undefined}
              className={`overflow-y-auto flex-1 min-h-0 flex flex-col gap-5 ${
                activeTab !== 'project' ? 'hidden' : ''
              }`}
            >
              <DatasetAccessSettingsSection
                ref={registerPanel('project')}
                onDirtyChange={(isDirty) => handleDirtyChange('project', isDirty)}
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
              <MemorySettingsSection
                ref={registerPanel('memory')}
                onDirtyChange={(isDirty) => handleDirtyChange('memory', isDirty)}
              />
            </div>

            {/* Library tabpanel */}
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
              <LibrarySettingsSection
                ref={registerPanel('library')}
                onDirtyChange={(isDirty) => handleDirtyChange('library', isDirty)}
              />
            </div>

            {/* System tabpanel */}
            <div
              role="tabpanel"
              tabIndex={0}
              id="tabpanel-system"
              aria-labelledby="tab-system"
              hidden={activeTab !== 'system'}
              style={activeTab !== 'system' ? { display: 'none' } : undefined}
              className={`overflow-y-auto flex-1 min-h-0 flex flex-col gap-5 ${
                activeTab !== 'system' ? 'hidden' : ''
              }`}
            >
              <SystemSettingsSection
                ref={registerPanel('system')}
                onDirtyChange={(isDirty) => handleDirtyChange('system', isDirty)}
              />
            </div>
          </div>
        </div>

        {/* Extracted Footer */}
        <SettingsFooter
          isAnyDirty={isAnyDirty}
          isSaving={isSaving}
          errorMessage={errorMessage}
          onSave={handleSave}
          onCancel={() => handleDismissAttempt(document.activeElement as HTMLElement)}
        />
      </Modal.Root>

      {/* Discard Confirmation Dialog */}
      <DiscardChangesModal
        isOpen={showDiscardConfirm}
        onContinueEditing={handleContinueEditing}
        onDiscard={handleDiscardChanges}
      />
    </>
  )
}
