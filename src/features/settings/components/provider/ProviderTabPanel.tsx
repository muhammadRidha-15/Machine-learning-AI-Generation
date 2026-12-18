// filepath: src/features/settings/components/provider/ProviderTabPanel.tsx

import { forwardRef, useImperativeHandle, useCallback } from 'react'
import { Button } from '../../../../shared/components/ui'
import { ProviderPicker } from './ProviderPicker'
import { ProviderConfigForm } from './ProviderConfigForm'
import { useProviderSettings, isDraftDifferent, providerDraftError } from '../../hooks/useProviderSettings'
import { providerApi } from '../../services/providerApi'
import { ProviderMeta, ProviderId, SettingsPanelHandle } from '../../settings.types'
import { LuCircleAlert } from 'react-icons/lu'

export interface ProviderTabPanelProps {
  meta?: ProviderMeta
  activeProviderId?: string
  onActiveProviderChanged?: (newActiveId: string) => void
  onSaved?: () => void
  onDirtyChange?: (isDirty: boolean) => void
}

export const ProviderTabPanel = forwardRef<SettingsPanelHandle, ProviderTabPanelProps>(
  function ProviderTabPanel(
    {
      activeProviderId: propActiveId,
      onActiveProviderChanged,
      onSaved,
      onDirtyChange,
    }: ProviderTabPanelProps,
    ref
  ) {
    const {
      providers,
      selectedProviderId,
      activeProviderId,
      selectedMeta,
      selectedDraft,
      selectedModels,
      mountLoading,
      mountError,
      modelFetchLoading,
      modelFetchError,
      status,
      actionError,
      loadInitialData,
      selectProvider,
      updateDraft,
      handleApiKeyBlur,
      fetchModelsForProvider,
      saveAndActivate,
      draftMap,
      baselineMap,
      setBaselineMap,
      setActiveProviderId,
      prevDirtyRef,
    } = useProviderSettings(propActiveId, onActiveProviderChanged, onDirtyChange)

    const validate = useCallback(async (): Promise<{ valid: boolean; error?: string }> => {
      for (const p of providers) {
        const draft = draftMap[p.id]
        const baseline = baselineMap[p.id]
        const isModified = isDraftDifferent(draft, baseline)
        const isActive = p.id === activeProviderId

        if (isActive || isModified) {
          if (!draft) continue
          const error = providerDraftError(p.id, draft)
          if (error) {
            if (selectedProviderId !== p.id) selectProvider(p.id)
            await new Promise((resolve) => setTimeout(resolve, 0))
            const fieldId = !draft.apiKey.trim() ? 'provider-api-key' : 'provider-endpoint-url'
            document.getElementById(fieldId)?.focus()
            return { valid: false, error: `${p.label}: ${error}` }
          }
        }
      }

      return { valid: true }
    }, [providers, draftMap, baselineMap, activeProviderId, selectedProviderId, selectProvider])

    const save = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
      try {
        const modifiedProviders = providers.filter((p) =>
          isDraftDifferent(draftMap[p.id], baselineMap[p.id])
        )

        for (const p of modifiedProviders) {
          const draft = draftMap[p.id]
          const finalModel = draft?.model || undefined
          const baseUrlToSave =
            draft?.baseUrl !== undefined ? draft.baseUrl.trim() : undefined
          await providerApi.saveProviderConfig(
            p.id,
            draft?.apiKey?.trim(),
            finalModel,
            baseUrlToSave
          )
        }

        const activeDraft = draftMap[activeProviderId as ProviderId]
        const nextActive = activeProviderId !== '9router' && !activeDraft?.apiKey.trim()
          ? '9router' : activeProviderId as ProviderId
        await providerApi.setActiveProvider(nextActive)
        setActiveProviderId(nextActive)
        onActiveProviderChanged?.(nextActive)

        setBaselineMap({ ...draftMap })
        if (prevDirtyRef) {
          prevDirtyRef.current = false
        }
        onDirtyChange?.(false)

        return { success: true }
      } catch (e) {
        return { success: false, error: String(e) }
      }
    }, [
      providers,
      draftMap,
      baselineMap,
      activeProviderId,
      onActiveProviderChanged,
      onDirtyChange,
      setBaselineMap,
      setActiveProviderId,
      prevDirtyRef,
    ])

    useImperativeHandle(ref, () => ({ validate, save }), [validate, save])

    if (mountError) {
      return (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-bg/10 border border-error text-error text-sm flex items-center justify-between"
        >
          <div className="flex items-center gap-2">
            <LuCircleAlert size={18} className="shrink-0" />
            <span>{mountError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadInitialData}
          >
            Coba Lagi
          </Button>
        </div>
      )
    }

    if (mountLoading) {
      return (
        <div className="flex items-center justify-center py-12 text-sm text-text-tertiary">
          Memuat konfigurasi provider...
        </div>
      )
    }

    return (
      <div className="flex flex-col gap-5">
        <ProviderPicker
          providers={providers}
          selectedId={selectedProviderId}
          activeId={activeProviderId}
          onSelect={selectProvider}
          draftMap={draftMap}
          baselineMap={baselineMap}
        />

        <ProviderConfigForm
          meta={selectedMeta}
          draft={selectedDraft}
          isActive={activeProviderId === selectedMeta.id}
          models={selectedModels}
          isFetchingModels={modelFetchLoading}
          modelFetchError={modelFetchError}
          status={status}
          errorMsg={actionError}
          onDraftChange={(partial) => updateDraft(selectedProviderId, partial)}
          onApiKeyBlur={() => handleApiKeyBlur(selectedProviderId)}
          onRefreshModels={() =>
            fetchModelsForProvider(selectedProviderId, selectedDraft.apiKey, selectedDraft.baseUrl)
          }
          onSaveAndActivate={async () => {
            await saveAndActivate(selectedProviderId)
            onSaved?.()
          }}
        />
      </div>
    )
  }
)
