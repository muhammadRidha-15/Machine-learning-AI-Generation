import { getCurrentWindow } from '@tauri-apps/api/window'
import { useEffect, useRef } from 'react'
import { ProjectPersistenceRuntime } from './projectPersistenceRuntime'

/** Mounts the one queue instance for the application shell and protects dirty close requests. */
export function useProjectPersistenceRuntime() {
  const runtimeRef = useRef<ProjectPersistenceRuntime | null>(null)
  if (!runtimeRef.current) runtimeRef.current = new ProjectPersistenceRuntime()

  useEffect(() => {
    const runtime = runtimeRef.current!
    let unlisten: (() => void) | undefined
    let closing = false
    let disposed = false

    void getCurrentWindow().onCloseRequested(async (event) => {
      if (closing || !runtime.dirty) return
      event.preventDefault()
      const result = await runtime.request({ kind: 'close-save' })
      if (result.status !== 'exported' && result.status !== 'superseded') return
      closing = true
      await getCurrentWindow().close()
    }).then((listener) => {
      if (disposed) {
        listener()
        return
      }
      unlisten = listener
    })

    return () => {
      disposed = true
      unlisten?.()
      runtime.dispose()
    }
  }, [])

  return runtimeRef.current
}
