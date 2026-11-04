import { getCurrentWindow } from '@tauri-apps/api/window'
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePipelineStore } from '../../stores/pipeline'
import { ProjectFileDialogs } from './components/ProjectFileDialogs'
import { ProjectFileDialogController } from './projectFileDialogController'
import { ProjectPersistenceRuntime } from './projectPersistenceRuntime'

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
  const closingRef = useRef(false)

  const closeWindow = useCallback(async () => {
    closingRef.current = true
    await getCurrentWindow().close()
  }, [])

  const requestOpen = useCallback(async () => {
    if (usePipelineStore.getState().dirty) {
      controller.openDirtyDialog('open-project')
      return
    }
    await runtime.request({ kind: 'open-project' })
    refreshAutoSave((value) => value + 1)
  }, [controller, runtime])

  const completeDirtySave = useCallback(async () => {
    const result = await runtime.request({ kind: 'manual-save' })
    if (result.status !== 'exported' && result.status !== 'superseded') return false
    if (controller.getSnapshot().dirtyIntent === 'open-project') {
      const opened = await runtime.request({ kind: 'open-project' })
      return opened.status === 'imported'
    }
    if (controller.getSnapshot().dirtyIntent === 'close-project') {
      await closeWindow()
    }
    refreshAutoSave((value) => value + 1)
    return true
  }, [closeWindow, controller, runtime])

  const discardDirtyChanges = useCallback(async () => {
    if (controller.getSnapshot().dirtyIntent === 'open-project') {
      const result = await runtime.request({ kind: 'open-project' })
      return result.status === 'imported'
    }
    if (controller.getSnapshot().dirtyIntent === 'close-project') {
      await closeWindow()
      return true
    }
    return false
  }, [closeWindow, controller, runtime])

  useEffect(() => {
    let unlisten: (() => void) | undefined
    let disposed = false
    void getCurrentWindow().onCloseRequested((event) => {
      if (closingRef.current) return
      if (!runtime.dirty) return
      event.preventDefault()
      controller.openDirtyDialog('close-project')
    }).then((listener) => {
      if (disposed) listener()
      else unlisten = listener
    })
    return () => {
      disposed = true
      unlisten?.()
      runtime.dispose()
    }
  }, [controller, runtime])

  const requestSave = useCallback(async () => {
    const result = await runtime.request({ kind: 'manual-save' })
    if (result.error === 'reload-requested') {
      const sourcePath = result.targetPath
      if (sourcePath) await runtime.request({ kind: 'open-project', sourcePath })
    }
    refreshAutoSave((value) => value + 1)
    return result
  }, [runtime])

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
    dialogs: <ProjectFileDialogs controller={controller} onSaveDirty={completeDirtySave} onDiscardDirty={discardDirtyChanges} />,
  }
}
