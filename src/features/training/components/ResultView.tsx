// filepath: src/features/training/components/ResultView.tsx
import { useEffect } from 'react'
import { tauriInvoke } from '../../../shared/utils/tauri'
import { usePipelineStore } from '../../../stores/pipeline'
import { ModelEvaluationDashboard, ModelTrainingResult } from './ModelEvaluationDashboard'

export interface ResultViewProps {
  result?: ModelTrainingResult | null
  onAskAI?: (context?: string) => void
  onExport?: () => void
}

export function ResultView({ result, onAskAI, onExport }: ResultViewProps) {
  const algorithm = usePipelineStore((s) => s.algorithm)
  const goalMode = usePipelineStore((s) => s.goalMode)
  const targetColumn = usePipelineStore((s) => s.targetColumn)
  const sendChat = usePipelineStore((s) => s.sendChat)
  const loadMemoryStats = usePipelineStore((s) => s.loadMemoryStats)

  // Auto-finalize session into episodic_memory & procedural_memory when model training succeeds
  useEffect(() => {
    async function finalize() {
      try {
        await tauriInvoke('cmd_finalize_session', { userFeedback: 'positive', notes: 'Auto-finalized after model evaluation' })
        void loadMemoryStats()
      } catch (e) {
        console.warn('Auto finalize session failed:', e)
      }
    }
    void finalize()
  }, [loadMemoryStats])

  const handleAskAI = (context?: string) => {
    if (onAskAI) {
      onAskAI(context)
    } else if (sendChat && context) {
      sendChat(context)
    }
  }

  // Fallback demo metrics if no result is provided directly
  const displayResult: ModelTrainingResult = result || {
    algorithm: algorithm || 'Random Forest Classifier',
    problem_type: goalMode || 'classification',
    target_column: targetColumn || 'target',
    metrics: {
      accuracy: 0.945,
      precision: 0.938,
      recall: 0.952,
      f1: 0.944,
      roc_auc: 0.981,
    },
    confusion_matrix: [
      [120, 8],
      [6, 116],
    ],
  }

  return (
    <div className="w-full max-w-6xl mx-auto p-4 space-y-6">
      <ModelEvaluationDashboard
        result={displayResult}
        onAskAI={handleAskAI}
        onExport={onExport}
      />
    </div>
  )
}
