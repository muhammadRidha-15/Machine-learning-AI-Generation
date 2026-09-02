// filepath: src/features/training/components/ResultView.tsx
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
