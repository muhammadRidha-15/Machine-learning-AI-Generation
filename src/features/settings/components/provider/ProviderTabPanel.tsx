// filepath: src/features/settings/components/provider/ProviderTabPanel.tsx

import { forwardRef, useImperativeHandle, useCallback } from 'react'
import { Button } from '../../../../shared/components/ui'
import { ProviderPicker } from './ProviderPicker'
import { ProviderConfigForm } from './ProviderConfigForm'
import { useProviderSettings, isDraftDifferent } from '../../hooks/useProviderSettings'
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

function isValidUrl(urlString: string): boolean {
  try {
    const url = new URL(urlString)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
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
      prevDirtyRef,
    } = useProviderSettings(propActiveId, onActiveProviderChanged, onDirtyChange)

    const validate = useCallback(async (): Promise<{ valid: boolean; error?: string }> => {
      for (const p of providers) {
        const draft = draftMap[p.id]
        const baseline = baselineMap[p.id]
        const isModified = isDraftDifferent(draft, baseline)
        const isActive = p.id === activeProviderId

        if (isActive || isModified) {
          const key = draft?.apiKey?.trim() ?? ''
          if (!key) {
            if (selectedProviderId !== p.id) {
              selectProvider(p.id)
            }
            await new Promise((resolve) => setTimeout(resolve, 0))
            const input = document.getElementById('provider-api-key') as HTMLInputElement | null
            input?.focus()
            return {
              valid: false,
              error: `API Key untuk ${p.label} tidak boleh kosong`,
            }
          }

          if (
            draft?.baseUrl !== undefined &&
            draft.baseUrl.trim() !== '' &&
            !isValidUrl(draft.baseUrl.trim())
          ) {
            if (selectedProviderId !== p.id) {
              selectProvider(p.id)
            }
            await new Promise((resolve) => setTimeout(resolve, 0))
            const input = document.getElementById('provider-endpoint-url') as HTMLInputElement | null
            input?.focus()
            return {
              valid: false,
              error: `Endpoint URL untuk ${p.label} tidak valid`,
            }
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
            draft?.apiKey?.trim() || undefined,
            finalModel,
            baseUrlToSave
          )
        }

        await providerApi.setActiveProvider(activeProviderId as ProviderId)
        onActiveProviderChanged?.(activeProviderId)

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
            fetchModelsForProvider(selectedProviderId, selectedDraft.apiKey)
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
