// filepath: src/features/settings/components/ProviderConfigForm.tsx

import { useState } from 'react'
import { Button, Card, Badge, Input, Select } from '../../../shared/components/ui'
import { ProviderMeta, ProviderDraft } from '../settings.types'
import {
  LuCheck,
  LuCircleAlert,
  LuEye,
  LuEyeOff,
  LuLock,
  LuRefreshCw,
  LuRotateCcw,
  LuZap,
} from 'react-icons/lu'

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
  const [showApiKey, setShowApiKey] = useState(false)

  const currentUrl = draft.baseUrl !== undefined ? draft.baseUrl : meta.endpoint
  const isCustomUrl =
    draft.baseUrl !== undefined &&
    draft.baseUrl.trim() !== '' &&
    draft.baseUrl.trim() !== meta.endpoint

  return (
    <Card className="border border-neutral-200 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-900/40 p-4 sm:p-5 flex flex-col gap-4">
      {/* Header Info */}
      <div className="flex items-center justify-between pb-2 border-b border-neutral-200/60 dark:border-neutral-800/60">
        <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
          {meta.description}
        </span>
        {isActive && (
          <Badge
            variant="primary"
            size="sm"
            className="bg-emerald-600 text-white font-semibold text-[10px] uppercase gap-1"
          >
            <LuCheck className="w-2.5 h-2.5 stroke-[3]" />
            PROVIDER AKTIF
          </Badge>
        )}
      </div>

      {/* Field 1: API Key */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="provider-api-key"
            className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5"
          >
            <span>API Key {meta.label}</span>
            <span className="text-rose-500">*</span>
          </label>
          <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            <LuLock className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Terenkripsi AES-256-GCM (enc:v1:...)</span>
          </div>
        </div>

        <div className="relative flex items-center">
          <Input
            id="provider-api-key"
            type={showApiKey ? 'text' : 'password'}
            aria-label={`API Key ${meta.label}`}
            placeholder={meta.placeholderKey}
            value={draft.apiKey}
            onChange={(e) => onDraftChange({ apiKey: e.target.value })}
            onBlur={onApiKeyBlur}
            className="w-full pr-24 font-mono text-xs bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700"
          />
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setShowApiKey((prev) => !prev)}
              className="text-[11px] font-medium text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200 h-6 px-2 gap-1"
              leftIcon={showApiKey ? <LuEyeOff size={12} /> : <LuEye size={12} />}
            >
              {showApiKey ? 'Sembunyikan' : 'Tampilkan'}
            </Button>
          </div>
        </div>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          Kunci didekripsi transparan di memory Rust Tauri dan tidak disimpan dalam plaintext.
        </p>
      </div>

      {/* Field 2: Custom Editable Base URL Endpoint */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="provider-endpoint-url"
            className="text-xs font-semibold text-neutral-800 dark:text-neutral-200"
          >
            Base URL Endpoint
          </label>
          {isCustomUrl && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onDraftChange({ baseUrl: '' })}
              className="text-[11px] text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200 h-6 px-2 gap-1"
              leftIcon={<LuRotateCcw size={11} />}
            >
              Reset ke Default
            </Button>
          )}
        </div>
        <Input
          id="provider-endpoint-url"
          type="text"
          aria-label={`Endpoint URL ${meta.label}`}
          value={currentUrl}
          onChange={(e) => onDraftChange({ baseUrl: e.target.value })}
          placeholder={meta.endpoint}
          className="font-mono text-xs bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700"
        />
      </div>

      {/* Field 3: Model Selector with Lazy Fetching */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="provider-model-select"
            className="text-xs font-semibold text-neutral-800 dark:text-neutral-200"
          >
            Model AI Terpilih
          </label>
          <div className="flex items-center gap-2">
            <Badge
              variant="success"
              size="sm"
              className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/60 font-medium text-[11px] gap-1 px-2 py-0.5"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
              <span>{models.length} Model Tersedia</span>
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={isFetchingModels || !draft.apiKey.trim()}
              onClick={onRefreshModels}
              title="Segarkan daftar model via cmd_fetch_provider_models"
              className="h-6 px-2 text-[11px] text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 gap-1"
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
        </div>

        {models.length > 0 ? (
          <Select
            id="provider-model-select"
            aria-label="Pilih Model"
            value={draft.model || models[0]}
            onChange={(e) => onDraftChange({ model: e.target.value })}
            className="text-xs bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 font-medium"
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
            className="text-xs bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700"
          >
            <option value="">
              {isFetchingModels
                ? 'Memuat daftar model dari API...'
                : 'Hubungkan API Key untuk memuat model dari API'}
            </option>
          </Select>
        )}

        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          Model ini akan otomatis menerima injeksi skill domain machine learning saat memandu interview dan merancang step pipeline.
        </p>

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
          className="bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white"
        >
          Simpan & Aktifkan Provider
        </Button>
      </div>
    </Card>
  )
}
