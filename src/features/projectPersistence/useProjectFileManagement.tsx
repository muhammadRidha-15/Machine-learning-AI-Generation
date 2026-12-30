import { useCallback, useEffect, useRef, useState } from 'react'
import { usePipelineStore, type PipelineStore } from '../../stores/pipeline'
import { ProjectFileDialogs } from './components/ProjectFileDialogs'
import { ProjectFileDialogController } from './projectFileDialogController'
import { ProjectPersistenceRuntime } from './projectPersistenceRuntime'
import { ProjectCloseGuardController } from './closeGuardController'
import { tauriCloseGuardAdapter, tauriCloseGuardBackend } from './tauriCloseGuardAdapter'

/** True when the workspace holds a dataset, pipeline, or active session worth protecting. */
const hasProjectContent = (state: PipelineStore) =>
  Boolean(
    state.csvPath ||
      state.datasetProfile ||
      state.currentSession ||
      state.plannedSteps.length > 0,
  )

const requiresInitialSave = (state: PipelineStore) => state.isNewReviewedImport && state.exportedRevision === null

/** Coordinates file-menu intent, app-close protection, and React-hosted queue dialogs. */
export function useProjectFileManagement() {
  const controllerRef = useRef<ProjectFileDialogController | null>(null)
  const pendingOpenPath = useRef<string | undefined>(undefined)
  if (!controllerRef.current) controllerRef.current = new ProjectFileDialogController()
  const runtimeRef = useRef<ProjectPersistenceRuntime | null>(null)
  if (!runtimeRef.current) runtimeRef.current = new ProjectPersistenceRuntime({ dialogs: controllerRef.current.dialogs })

  const controller = controllerRef.current
  const runtime = runtimeRef.current
  const dirty = usePipelineStore((state) => state.dirty)
  usePipelineStore((state) => state.revision)
  const projectGeneration = usePipelineStore((state) => state.projectGeneration)
  const needsInitialSave = usePipelineStore(requiresInitialSave)
  const initialSaveAttempted = useRef<number | null>(null)
  const savingInitial = useRef<number | null>(null)
  const [savingGeneration, setSavingGeneration] = useState<number | null>(null)
  const [, refreshAutoSave] = useState(0)
  const closeGuardRef = useRef<ProjectCloseGuardController | null>(null)
  if (!closeGuardRef.current) {
    closeGuardRef.current = new ProjectCloseGuardController({
      adapter: tauriCloseGuardAdapter,
      backend: tauriCloseGuardBackend,
      queue: runtime.queue,
      dialogs: controller,
      isDirty: () => usePipelineStore.getState().dirty,
      isAutoSaveEnabled: () => runtime.autoSave.enabled,
      hasActivePath: () => usePipelineStore.getState().activePath !== null,
    })
  }
  const closeGuard = closeGuardRef.current

  const handleOpenResult = useCallback(
    (result: { status: string; error?: string }) => {
      if (result.status === 'failed') {
        controller.setOpenError(result.error ?? 'Gagal membuka file proyek.')
      } else if (result.status === 'superseded') {
        controller.setSaveInfo('Proyek ini sudah terbuka di workspace.')
      }
    },
    [controller],
  )

  const requestOpen = useCallback(async (sourcePath?: string) => {
    const state = usePipelineStore.getState()
    const hasUnsavedWork = state.dirty && (hasProjectContent(state) || state.revision > 0)
    if (hasUnsavedWork) {
      pendingOpenPath.current = sourcePath
      controller.openDirtyDialog('open-project')
      return
    }
    const result = await runtime.request({ kind: 'open-project', sourcePath })
    handleOpenResult(result)
    refreshAutoSave((value) => value + 1)
  }, [controller, handleOpenResult, runtime])

  const completeDirtySave = useCallback(async () => {
    const intent = controller.getSnapshot().dirtyIntent
    const result = await runtime.request({ kind: 'manual-save' })
    if (result.status !== 'exported' && result.status !== 'superseded') return false
    if (intent === 'open-project') {
      // The changes are saved, so the dialog must not stay stuck if the user
      // cancels the native picker or the import itself fails.
      const sourcePath = pendingOpenPath.current
      pendingOpenPath.current = undefined
      const openResult = await runtime.request({ kind: 'open-project', sourcePath })
      handleOpenResult(openResult)
      return true
    }
    if (intent === 'close-project') {
      return closeGuard.save()
    }
    refreshAutoSave((value) => value + 1)
    return true
  }, [closeGuard, controller, handleOpenResult, runtime])

  const discardDirtyChanges = useCallback(async () => {
    const intent = controller.getSnapshot().dirtyIntent
    if (intent === 'open-project') {
      // The user already chose to discard; always resolve the dialog so a
      // cancelled native picker or failed import cannot strand the modal.
      const sourcePath = pendingOpenPath.current
      pendingOpenPath.current = undefined
      const openResult = await runtime.request({ kind: 'open-project', sourcePath, discardConfirmed: true })
      handleOpenResult(openResult)
      return true
    }
    if (intent === 'close-project') {
      return closeGuard.discard()
    }
    return false
  }, [closeGuard, controller, handleOpenResult, runtime])

  useEffect(() => {
    closeGuard.attach()
    return () => {
      closeGuard.dispose()
      runtime.dispose()
    }
  }, [closeGuard, runtime])

  const saveProject = useCallback(async (kind: 'manual-save' | 'save-as') => {
    const state = usePipelineStore.getState()
    if (state.pendingDatasetReview) return { status: 'cancelled' as const }
    if (kind === 'manual-save' && !hasProjectContent(state)) {
      controller.setSaveInfo('Belum ada proyek aktif untuk disimpan. Upload dataset terlebih dahulu.')
      return { status: 'superseded' as const }
    }
    const generation = state.projectGeneration
    const isInitialSave = requiresInitialSave(state)
    if (isInitialSave) {
      if (savingInitial.current === generation) return { status: 'cancelled' as const }
      initialSaveAttempted.current = generation
      savingInitial.current = generation
      setSavingGeneration(generation)
    }
    try {
      const result = await runtime.request({ kind })
      if (usePipelineStore.getState().projectGeneration !== generation) return result
      if (result.status === 'failed') {
        controller.setSaveError(result.error ?? 'Terjadi kesalahan saat menyimpan proyek.')
      } else if (result.status === 'blocked-target') {
        controller.setSaveError(result.error ?? (kind === 'manual-save'
          ? 'File tujuan tidak dapat ditulis. Gunakan "Simpan Proyek Sebagai..." untuk memilih lokasi lain.'
          : 'File tujuan tidak dapat ditulis.'))
      } else if (result.status === 'superseded' && kind === 'manual-save') {
        controller.setSaveInfo('Proyek sudah dalam kondisi tersimpan terbaru, tidak ada perubahan untuk disimpan.')
      }
      refreshAutoSave((value) => value + 1)
      return result
    } finally {
      if (isInitialSave && savingInitial.current === generation) {
        savingInitial.current = null
        setSavingGeneration(null)
      }
    }
  }, [controller, runtime])

  const requestSave = useCallback(() => saveProject('manual-save'), [saveProject])
  const requestSaveAs = useCallback(() => saveProject('save-as'), [saveProject])

  useEffect(() => {
    if (needsInitialSave && initialSaveAttempted.current !== projectGeneration) void requestSave()
  }, [needsInitialSave, projectGeneration, requestSave])

  const setAutoSaveEnabled = useCallback(async (enabled: boolean) => {
    await runtime.autoSave.setEnabled(enabled)
    refreshAutoSave((value) => value + 1)
  }, [runtime])

  const retryAutoSave = useCallback(async () => {
    await runtime.autoSave.retry()
    refreshAutoSave((value) => value + 1)
  }, [runtime])

  return {
    dirty,
    needsInitialSave,
    isSavingInitial: savingGeneration === projectGeneration,
    autoSave: { enabled: runtime.autoSave.enabled, runtime: runtime.autoSave.runtime },
    requestOpen,
    requestSave,
    requestSaveAs,
    setAutoSaveEnabled,
    retryAutoSave,
    dialogs: <ProjectFileDialogs controller={controller} onSaveDirty={completeDirtySave} onDiscardDirty={discardDirtyChanges} onCancelDirty={() => { pendingOpenPath.current = undefined; void closeGuard.cancel() }} />,
  }
}
