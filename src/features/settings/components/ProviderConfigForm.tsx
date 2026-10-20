// filepath: src/features/settings/components/ProviderConfigForm.tsx

import { Button, Card, Badge, Input, Select } from '../../../shared/components/ui'
import { ProviderMeta, ProviderDraft } from '../settings.types'
import { LuCheck, LuCircleAlert, LuRefreshCw, LuZap } from 'react-icons/lu'

interface ProviderConfigFormProps {
  meta: ProviderMeta
  draft: ProviderDraft
  isActive: boolean
  models: string[]
  isFetchingModels: boolean
  modelFetchError: string | null
  status: 'idle' | 'testing' | 'success' | 'error'
  errorMsg: string
  onDraftChange: (partial: Partial<ProviderDraft>) => void
  onApiKeyBlur: () => void
  onRefreshModels: () => void
  onSaveAndActivate: () => void
}

export function ProviderConfigForm({
  meta,
  draft,
  isActive,
  models,
  isFetchingModels,
  modelFetchError,
  status,
  errorMsg,
  onDraftChange,
  onApiKeyBlur,
  onRefreshModels,
  onSaveAndActivate,
}: ProviderConfigFormProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* Header Info */}
      <Card
        className={`p-3.5 flex items-center justify-between ${
          isActive ? 'border-primary bg-primary/5' : 'bg-surface-raised/40'
        }`}
      >
        <span className="text-sm font-semibold text-text-primary">
          {meta.description}
        </span>
        {isActive && (
          <Badge variant="primary" size="sm" className="font-semibold">
            PROVIDER AKTIF
          </Badge>
        )}
      </Card>

      {/* Endpoint Readonly */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="provider-endpoint-url"
          className="text-xs font-medium text-text-secondary"
        >
          Endpoint URL:
        </label>
        <Input
          id="provider-endpoint-url"
          type="text"
          disabled
          value={draft.baseUrl || meta.endpoint}
          className="bg-surface-raised text-text-tertiary cursor-not-allowed"
        />
      </div>

      {/* API Key */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="provider-api-key"
          className="text-xs font-medium text-text-secondary"
        >
          API Key {meta.label}:
        </label>
        <Input
          id="provider-api-key"
          type="password"
          aria-label={`API Key ${meta.label}`}
          placeholder={meta.placeholderKey}
          value={draft.apiKey}
          onChange={(e) => onDraftChange({ apiKey: e.target.value })}
          onBlur={onApiKeyBlur}
        />
      </div>

      {/* Model Selection */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="provider-model-select"
            className="text-xs font-medium text-text-secondary"
          >
            Pilih Model:
          </label>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isFetchingModels || !draft.apiKey.trim()}
            onClick={onRefreshModels}
            leftIcon={
              <LuRefreshCw
                size={12}
                className={isFetchingModels ? 'animate-spin' : ''}
              />
            }
          >
            {isFetchingModels ? 'Memuat...' : 'Refresh List'}
          </Button>
        </div>

        {models.length > 0 ? (
          <Select
            id="provider-model-select"
            aria-label="Pilih Model"
            value={draft.model || models[0]}
            onChange={(e) => onDraftChange({ model: e.target.value })}
          >
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        ) : (
          <Select
            id="provider-model-select"
            aria-label="Pilih Model"
            disabled
          >
            <option value="">
              {isFetchingModels
                ? 'Memuat daftar model dari API...'
                : 'Hubungkan API Key untuk memuat model dari API'}
            </option>
          </Select>
        )}

        {modelFetchError && (
          <p
            data-testid="model-fetch-error"
            className="text-xs text-error mt-1 flex items-center gap-1.5"
          >
            <LuCircleAlert size={14} className="shrink-0" />
            <span>{modelFetchError}</span>
          </p>
        )}
      </div>

      {/* Error Alert */}
      {errorMsg && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-error-bg/10 border border-error text-error text-xs flex items-center gap-2"
        >
          <LuCircleAlert size={16} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Success Alert */}
      {status === 'success' && (
        <div
          role="status"
          className="p-3 rounded-lg bg-success-bg/10 border border-success text-success text-xs flex items-center gap-2"
        >
          <LuCheck size={16} className="shrink-0" />
          <span>Terhubung ke provider {meta.label}!</span>
        </div>
      )}

      {/* Action Button */}
      <div className="flex justify-end pt-2">
        <Button
          type="button"
          variant="primary"
          size="md"
          isLoading={status === 'testing'}
          leftIcon={<LuZap size={14} />}
          onClick={onSaveAndActivate}
        >
          Simpan & Aktifkan Provider
        </Button>
      </div>
    </div>
  )
}
