// filepath: src/features/settings/components/ProviderTabPanel.tsx

import { Button } from '../../../shared/components/ui'
import { ProviderPicker } from './ProviderPicker'
import { ProviderConfigForm } from './ProviderConfigForm'
import { useProviderSettings } from '../hooks/useProviderSettings'
import { ProviderMeta } from '../settings.types'
import { LuCircleAlert } from 'react-icons/lu'

export interface ProviderTabPanelProps {
  meta?: ProviderMeta
  activeProviderId?: string
  onActiveProviderChanged?: (newActiveId: string) => void
  onSaved?: () => void
}

export function ProviderTabPanel({
  activeProviderId: propActiveId,
  onActiveProviderChanged,
  onSaved,
}: ProviderTabPanelProps) {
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
  } = useProviderSettings(propActiveId, onActiveProviderChanged)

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
