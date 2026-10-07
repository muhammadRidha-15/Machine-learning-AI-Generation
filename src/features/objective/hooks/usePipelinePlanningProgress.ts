import { useState, useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'

export interface PlanningProgressEvent {
  phase?: 'planning' | 'playback'
  step: number
  total_steps?: number
  step_name: string
  status: 'in_progress' | 'completed'
  message: string
}

export const INITIAL_PLANNING_PROGRESS: PlanningProgressEvent = {
  phase: 'planning',
  step: 1,
  total_steps: 4,
  step_name: 'Analisis Karakteristik Dataset',
  status: 'in_progress',
  message: 'Menganalisis karakteristik dataset dan parameter target...',
}

export function usePipelinePlanningProgress(isActive: boolean): PlanningProgressEvent {
  const [progress, setProgress] = useState<PlanningProgressEvent>(INITIAL_PLANNING_PROGRESS)

  useEffect(() => {
    if (!isActive) {
      setProgress(INITIAL_PLANNING_PROGRESS)
      return
    }

    let unlistenFn: (() => void) | null = null

    const setupListener = async () => {
      try {
        const unlisten = await listen<PlanningProgressEvent>(
          'pipeline:planning_progress',
          (event) => {
            if (event.payload && typeof event.payload.step === 'number') {
              setProgress(event.payload)
            }
          }
        )
        unlistenFn = unlisten
      } catch (err) {
        console.warn('Gagal listen pipeline:planning_progress event:', err)
      }
    }

    void setupListener()

    return () => {
      if (unlistenFn) {
        unlistenFn()
      }
    }
  }, [isActive])

  return progress
}
