// filepath: src/features/settings/hooks/useProviderSettings.ts

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { PROVIDERS } from '../providers.config'
import { providerApi } from '../services/providerApi'
import {
  ProviderId,
  ProviderDraft,
  ProviderDraftMap,
  ProviderBaselineMap,
} from '../settings.types'

const DEFAULT_PROVIDER_ID: ProviderId = '9router'

export function isDraftDifferent(draft?: ProviderDraft, baseline?: ProviderDraft): boolean {
  if (!draft || !baseline) return false
  return (
    draft.apiKey !== baseline.apiKey ||
    draft.model !== baseline.model ||
    draft.baseUrl !== baseline.baseUrl
  )
}

function createEmptyDrafts(): ProviderDraftMap {
  const drafts = {} as ProviderDraftMap
  for (const p of PROVIDERS) {
    drafts[p.id] = {
      apiKey: '',
      model: '',
      baseUrl: p.endpoint,
    }
  }
  return drafts
}

export function useProviderSettings(
  initialActiveId?: string,
  onActiveChanged?: (newId: string) => void,
  onDirtyChange?: (isDirty: boolean) => void
) {
  const [selectedProviderId, setSelectedProviderId] = useState<ProviderId>(
    (initialActiveId as ProviderId) || DEFAULT_PROVIDER_ID
  )
  const [activeProviderId, setActiveProviderId] = useState<string>(
    initialActiveId || DEFAULT_PROVIDER_ID
  )
  const [baselineMap, setBaselineMap] = useState<ProviderBaselineMap>(createEmptyDrafts)
  const [draftMap, setDraftMap] = useState<ProviderDraftMap>(createEmptyDrafts)
  const [modelsMap, setModelsMap] = useState<Partial<Record<ProviderId, string[]>>>({})
  const [mountLoading, setMountLoading] = useState(true)
  const [mountError, setMountError] = useState<string | null>(null)
  const [modelFetchLoading, setModelFetchLoading] = useState(false)
  const [modelFetchError, setModelFetchError] = useState<string | null>(null)
  const [status, setStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [actionError, setActionError] = useState('')

  const isDirty = useMemo(() => {
    return PROVIDERS.some((p) => {
      return isDraftDifferent(draftMap[p.id], baselineMap[p.id])
    })
  }, [draftMap, baselineMap])

  const prevDirtyRef = useRef(false)
  const onDirtyChangeRef = useRef(onDirtyChange)
  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange
  }, [onDirtyChange])

  useEffect(() => {
    if (mountLoading) return
    if (prevDirtyRef.current !== isDirty) {
      prevDirtyRef.current = isDirty
      onDirtyChangeRef.current?.(isDirty)
    }
  }, [isDirty, mountLoading])

  const loadInitialData = useCallback(async () => {
    setMountLoading(true)
    setMountError(null)

    // 1. Resolve active provider from store with fallback
    let currentActive = DEFAULT_PROVIDER_ID
    try {
      const active = await providerApi.getActiveProvider()
      const matched = PROVIDERS.find((p) => p.id === active)
      if (matched) {
        currentActive = matched.id
      }
    } catch {
      currentActive = DEFAULT_PROVIDER_ID
    }
    setActiveProviderId(currentActive)
    setSelectedProviderId(currentActive)

    // 2. Upfront load configuration for all supported providers
    try {
      const configs = await Promise.all(
        PROVIDERS.map((p) => providerApi.getProviderConfig(p.id))
      )

      const baselines = {} as ProviderBaselineMap
      const drafts = {} as ProviderDraftMap

      PROVIDERS.forEach((p, idx) => {
        const conf = configs[idx]
        const key = conf?.apiKey ?? conf?.api_key ?? ''
        const model = conf?.model ?? conf?.selected_model ?? ''

        let baseUrl: string | undefined
        const rawBaseUrl = conf?.baseUrl !== undefined ? conf.baseUrl : conf?.base_url
        if (rawBaseUrl !== undefined && rawBaseUrl !== null) {
          baseUrl = rawBaseUrl
        } else {
          baseUrl = p.endpoint
        }

        baselines[p.id] = { apiKey: key, model, baseUrl }
        drafts[p.id] = { apiKey: key, model, baseUrl }
      })

      setBaselineMap(baselines)
      setDraftMap(drafts)
      setMountError(null)
    } catch {
      setMountError('Gagal memuat konfigurasi provider. Silakan coba lagi.')
    } finally {
      setMountLoading(false)
    }
  }, [])

  useEffect(() => {
    loadInitialData()
  }, [loadInitialData])

  const fetchModelsForProvider = useCallback(
    async (providerId: ProviderId, apiKey: string) => {
      // Validate predicate: strictly non-empty trimmed key
      if (!apiKey || apiKey.trim().length === 0) {
        return
      }

      setModelFetchLoading(true)
      setModelFetchError(null)

      try {
        const modelList = await providerApi.fetchProviderModels(providerId, apiKey.trim())

        if (Array.isArray(modelList) && modelList.length > 0) {
          setModelsMap((prev) => ({ ...prev, [providerId]: modelList }))
          // If no model selected, default to first fetched model
          setDraftMap((prev) => {
            const current = prev[providerId]
            if (!current?.model) {
              return {
                ...prev,
                [providerId]: { ...current, model: modelList[0] },
              }
            }
            return prev
          })
        } else {
          // Fall back to default provider models
          const meta = PROVIDERS.find((p) => p.id === providerId)
          setModelsMap((prev) => ({ ...prev, [providerId]: meta?.models ?? [] }))
        }
      } catch {
        // Fall back to default configured models and preserve user input
        const meta = PROVIDERS.find((p) => p.id === providerId)
        setModelsMap((prev) => ({ ...prev, [providerId]: meta?.models ?? [] }))
        setModelFetchError('Gagal mengambil model dari API. Menggunakan daftar model bawaan.')
      } finally {
        setModelFetchLoading(false)
      }
    },
    []
  )

  const selectProvider = useCallback(
    (id: ProviderId) => {
      setSelectedProviderId(id)
      setModelFetchError(null)
      setStatus('idle')
      setActionError('')

      // Lazy fetch dynamic models on selection change if apiKey satisfies predicate
      const draft = draftMap[id]
      if (draft && draft.apiKey.trim().length > 0 && !modelsMap[id]) {
        fetchModelsForProvider(id, draft.apiKey)
      }
    },
    [draftMap, modelsMap, fetchModelsForProvider]
  )

  const updateDraft = useCallback((id: ProviderId, partial: Partial<ProviderDraft>) => {
    setDraftMap((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        ...partial,
      },
    }))
  }, [])

  const handleApiKeyBlur = useCallback(
    (id: ProviderId) => {
      const draft = draftMap[id]
      if (draft && draft.apiKey.trim().length > 0) {
        fetchModelsForProvider(id, draft.apiKey)
      }
    },
    [draftMap, fetchModelsForProvider]
  )

  const selectedMeta = PROVIDERS.find((p) => p.id === selectedProviderId) || PROVIDERS[0]
  const selectedDraft = draftMap[selectedProviderId] || {
    apiKey: '',
    model: '',
    baseUrl: selectedMeta.endpoint,
  }
  const selectedModels = modelsMap[selectedProviderId] || selectedMeta.models

  const saveAndActivate = useCallback(
    async (id: ProviderId) => {
      const draft = draftMap[id]
      if (!draft || (!draft.apiKey.trim() && !baselineMap[id]?.apiKey)) {
        setActionError('API Key tidak boleh kosong')
        return
      }

      setStatus('testing')
      setActionError('')

      try {
        const finalModel = draft.model || selectedModels[0] || undefined
        const baseUrlToSave =
          draft.baseUrl !== undefined ? draft.baseUrl.trim() : undefined
        await providerApi.saveProviderConfig(
          id,
          draft.apiKey.trim() || undefined,
          finalModel,
          baseUrlToSave
        )

        await providerApi.setActiveProvider(id)
        setActiveProviderId(id)
        onActiveChanged?.(id)

        const ok = await providerApi.testProviderConnection(id)
        if (ok) {
          setStatus('success')
          setBaselineMap((prev) => ({
            ...prev,
            [id]: { ...draft, model: finalModel || '', baseUrl: draft.baseUrl },
          }))
        } else {
          setStatus('error')
          const meta = PROVIDERS.find((p) => p.id === id)
          setActionError(
            `Gagal terhubung ke provider ${meta?.label || id}. Pastikan API key dan model valid.`
          )
        }
      } catch (e) {
        setStatus('error')
        setActionError(String(e))
      }
    },
    [draftMap, baselineMap, selectedModels, onActiveChanged]
  )

  return {
    providers: PROVIDERS,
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
    isDirty,
    prevDirtyRef,
  }
}
