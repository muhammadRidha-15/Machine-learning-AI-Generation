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

const CACHE_STORAGE_KEY = 'mlflow-studio:provider-models-cache'
let memoryModelsCache: Partial<Record<ProviderId, string[]>> = {}

export function loadCachedModels(): Partial<Record<ProviderId, string[]>> {
  if (Object.keys(memoryModelsCache).length > 0) {
    return memoryModelsCache
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(CACHE_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') {
          memoryModelsCache = parsed
          return memoryModelsCache
        }
      }
    } catch {
      // Ignore storage read error
    }
  }
  return memoryModelsCache
}

export function saveCachedModels(map: Partial<Record<ProviderId, string[]>>): void {
  memoryModelsCache = map
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(map))
    } catch {
      // Ignore storage write error
    }
  }
}

export function clearModelsCache(): void {
  memoryModelsCache = {}
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(CACHE_STORAGE_KEY)
    } catch {
      // Ignore
    }
  }
}

export function isDraftDifferent(draft?: ProviderDraft, baseline?: ProviderDraft): boolean {
  if (!draft || !baseline) return false
  return (
    draft.apiKey !== baseline.apiKey ||
    draft.model !== baseline.model ||
    draft.baseUrl !== baseline.baseUrl
  )
}

export function providerDraftError(id: ProviderId, draft: ProviderDraft): string | null {
  const key = draft.apiKey.trim()
  const url = draft.baseUrl?.trim() ?? ''
  const isDefaultRouterUrl =
    id === '9router' && url === PROVIDERS.find((provider) => provider.id === '9router')?.endpoint
  if (!key && url && !isDefaultRouterUrl) {
    return 'Jika mengisi Base URL, API Key wajib diisi'
  }
  if (url) {
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error()
    } catch {
      return 'Base URL tidak valid'
    }
  }
  return null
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
  const [modelsMap, setModelsMap] = useState<Partial<Record<ProviderId, string[]>>>(loadCachedModels)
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

  // 1. fetchModelsForProvider defined first so loadInitialData can depend on it
  const fetchModelsForProvider = useCallback(
    async (providerId: ProviderId, apiKey: string, baseUrl?: string) => {
      // Validate predicate: strictly non-empty trimmed key
      if (!apiKey || apiKey.trim().length === 0) {
        return
      }

      setModelFetchLoading(true)
      setModelFetchError(null)

      try {
        const modelList = await providerApi.fetchProviderModels(
          providerId,
          apiKey.trim(),
          baseUrl
        )

        if (Array.isArray(modelList) && modelList.length > 0) {
          setModelsMap((prev) => {
            const next = { ...prev, [providerId]: modelList }
            saveCachedModels(next)
            return next
          })
          // If no model selected, default to first fetched model in draft (and baseline if empty to avoid unwanted dirty)
          setBaselineMap((prev) => {
            const current = prev[providerId]
            if (current && !current.model) {
              return {
                ...prev,
                [providerId]: { ...current, model: modelList[0] },
              }
            }
            return prev
          })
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
          // API returned empty list — keep empty, no fallback
          setModelsMap((prev) => {
            const next = { ...prev, [providerId]: [] }
            saveCachedModels(next)
            return next
          })
        }
      } catch {
        // Fetch failed — keep empty, no fallback to static defaults
        setModelsMap((prev) => {
          const next = { ...prev, [providerId]: [] }
          saveCachedModels(next)
          return next
        })
        setModelFetchError('Gagal mengambil model dari API. Pastikan API key valid dan coba lagi.')
      } finally {
        setModelFetchLoading(false)
      }
    },
    []
  )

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
          baseUrl = key || p.id === '9router' ? p.endpoint : ''
        }

        baselines[p.id] = { apiKey: key, model, baseUrl }
        drafts[p.id] = { apiKey: key, model, baseUrl }
      })

      setBaselineMap(baselines)
      setDraftMap(drafts)
      setMountError(null)

      // Auto-fetch dynamic models on initial load for active provider if apiKey is present and models not cached
      const activeDraft = drafts[currentActive]
      if (activeDraft && activeDraft.apiKey.trim().length > 0) {
        const cached = loadCachedModels()
        if (!cached[currentActive] || cached[currentActive]!.length === 0) {
          fetchModelsForProvider(currentActive, activeDraft.apiKey, activeDraft.baseUrl)
        }
      }
    } catch {
      setMountError('Gagal memuat konfigurasi provider. Silakan coba lagi.')
    } finally {
      setMountLoading(false)
    }
  }, [fetchModelsForProvider])

  useEffect(() => {
    loadInitialData()
  }, [loadInitialData])


  const selectProvider = useCallback(
    (id: ProviderId) => {
      setSelectedProviderId(id)
      setModelFetchError(null)
      setStatus('idle')
      setActionError('')

      // Lazy fetch dynamic models on selection change if apiKey satisfies predicate and not yet cached
      const draft = draftMap[id]
      if (draft && draft.apiKey.trim().length > 0) {
        const cached = loadCachedModels()
        if (!cached[id] || cached[id]!.length === 0) {
          fetchModelsForProvider(id, draft.apiKey, draft.baseUrl)
        }
      }
    },
    [draftMap, fetchModelsForProvider]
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
        fetchModelsForProvider(id, draft.apiKey, draft.baseUrl)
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
  const selectedModels = useMemo(() => {
    const list = modelsMap[selectedProviderId]
    if (list && list.length > 0) {
      if (selectedDraft.model && !list.includes(selectedDraft.model)) {
        return [selectedDraft.model, ...list]
      }
      return list
    }
    if (selectedDraft.model && selectedDraft.model.trim().length > 0) {
      return [selectedDraft.model]
    }
    return []
  }, [modelsMap, selectedProviderId, selectedDraft.model])

  const saveAndActivate = useCallback(
    async (id: ProviderId) => {
      const draft = draftMap[id]
      if (!draft) return
      const validationError = providerDraftError(id, draft)
      if (validationError) {
        setActionError(validationError)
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
          draft.apiKey.trim(),
          finalModel,
          baseUrlToSave
        )

        if (!draft.apiKey.trim()) {
          if (id === activeProviderId && id !== DEFAULT_PROVIDER_ID) {
            await providerApi.setActiveProvider(DEFAULT_PROVIDER_ID)
            setActiveProviderId(DEFAULT_PROVIDER_ID)
            onActiveChanged?.(DEFAULT_PROVIDER_ID)
          }
          setBaselineMap((prev) => ({ ...prev, [id]: { ...draft } }))
          setStatus('idle')
          return
        }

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
    [draftMap, activeProviderId, selectedModels, onActiveChanged]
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
