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

/** Coordinates file-menu intent, app-close protection, and React-hosted queue dialogs. */
export function useProjectFileManagement() {
  const controllerRef = useRef<ProjectFileDialogController | null>(null)
  if (!controllerRef.current) controllerRef.current = new ProjectFileDialogController()
  const runtimeRef = useRef<ProjectPersistenceRuntime | null>(null)
  if (!runtimeRef.current) runtimeRef.current = new ProjectPersistenceRuntime({ dialogs: controllerRef.current.dialogs })

  const controller = controllerRef.current
  const runtime = runtimeRef.current
  const dirty = usePipelineStore((state) => state.dirty)
  usePipelineStore((state) => state.revision)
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
      }
    },
    [controller],
  )

  const requestOpen = useCallback(async () => {
    const state = usePipelineStore.getState()
    const hasUnsavedWork = state.dirty && (hasProjectContent(state) || state.revision > 0)
    if (hasUnsavedWork) {
      controller.openDirtyDialog('open-project')
      return
    }
    const result = await runtime.request({ kind: 'open-project' })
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
      const openResult = await runtime.request({ kind: 'open-project' })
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
      const openResult = await runtime.request({ kind: 'open-project' })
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

  const requestSave = useCallback(async () => {
    const result = await runtime.request({ kind: 'manual-save' })
    if (result.error === 'reload-requested') {
      const sourcePath = result.targetPath
      if (sourcePath) {
        const openResult = await runtime.request({ kind: 'open-project', sourcePath })
        handleOpenResult(openResult)
      }
    }
    refreshAutoSave((value) => value + 1)
    return result
  }, [handleOpenResult, runtime])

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
    autoSave: { enabled: runtime.autoSave.enabled, runtime: runtime.autoSave.runtime },
    requestOpen,
    requestSave,
    requestSaveAs: () => runtime.request({ kind: 'save-as' }),
    setAutoSaveEnabled,
    retryAutoSave,
    dialogs: <ProjectFileDialogs controller={controller} onSaveDirty={completeDirtySave} onDiscardDirty={discardDirtyChanges} onCancelDirty={() => { void closeGuard.cancel() }} />,
  }
}
