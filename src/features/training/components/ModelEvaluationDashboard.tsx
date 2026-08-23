// filepath: src/features/training/components/ModelEvaluationDashboard.tsx
import { useMemo } from 'react'
import { MetricCard } from './MetricCard'
import { ConfusionMatrixHeatmap } from './ConfusionMatrixHeatmap'
import { PlotVisualizer } from './PlotVisualizer'
import { ModelInfoSummary } from './ModelInfoSummary'
import { usePipelineStore } from '../../../stores/pipeline'
import { LuDownload, LuLayers, LuSparkles } from 'react-icons/lu'
import { IoBulbSharp } from 'react-icons/io5'

export interface ModelTrainingResult {
  model_id?: string
  metrics?: Record<string, any>
  feature_names?: string[]
  target_column?: string
  problem_type?: string
  algorithm?: string
  confusion_matrix?: number[][] | null
  roc_auc?: number | null
  model_path?: string
  duration_ms?: number
  plots?: Record<string, string>
}

export interface ModelEvaluationDashboardProps {
  metrics?: Record<string, any>
  plots?: Record<string, string>
  result?: ModelTrainingResult | null
  algorithm?: string
  problemType?: string
  targetColumn?: string
  durationMs?: number
  featureNames?: string[]
  onAskAI?: (context?: string) => void
  onExport?: () => void
  className?: string
}

export function ModelEvaluationDashboard({
  metrics: rawMetrics,
  plots: rawPlots,
  result,
  algorithm: propAlgorithm,
  problemType: propProblemType,
  targetColumn: propTargetColumn,
  durationMs: propDurationMs,
  featureNames: propFeatureNames,
  onAskAI: propOnAskAI,
  onExport,
  className = '',
}: ModelEvaluationDashboardProps) {
  const sendChat = usePipelineStore((s) => s.sendChat)

  const handleAskAI = (contextMessage?: string) => {
    if (propOnAskAI) {
      propOnAskAI(contextMessage)
    } else {
      const msg = contextMessage || `Analisis hasil evaluasi model ${algorithm} dan berikan rekomendasi peningkatan.`
      sendChat(msg)
    }
  }
  // Merge props and result object gracefully
  const metrics = useMemo(() => {
    return rawMetrics || result?.metrics || {}
  }, [rawMetrics, result])

  const plots = useMemo(() => {
    return rawPlots || result?.plots || {}
  }, [rawPlots, result])

  const algorithm = result?.algorithm || propAlgorithm || 'Model ML'
  const problemType = (result?.problem_type || propProblemType || 'classification').toLowerCase()
  const targetColumn = result?.target_column || propTargetColumn
  const durationMs = result?.duration_ms ?? propDurationMs
  const featureNames = result?.feature_names || propFeatureNames || []
  const confusionMatrix = result?.confusion_matrix || metrics?.confusion_matrix || null
  const modelId = result?.model_id

  const isClassification = problemType === 'classification'

  // Standard metric keys ordering
  const primaryMetricKeys = isClassification
    ? ['accuracy', 'f1', 'precision', 'recall', 'roc_auc']
    : ['r2', 'mae', 'rmse', 'mse']

  const metricTitles: Record<string, string> = {
    accuracy: 'Accuracy',
    precision: 'Precision',
    recall: 'Recall',
    f1: 'F1-Score',
    roc_auc: 'ROC-AUC',
    r2: 'R² Score',
    mae: 'MAE',
    mse: 'MSE',
    rmse: 'RMSE',
  }

  // Filter available metrics to render
  const availableMetricEntries = useMemo(() => {
    const entries: { keyName: string; name: string; value: any }[] = []

    // Primary ordered metrics
    primaryMetricKeys.forEach((key) => {
      if (metrics[key] !== undefined && metrics[key] !== null) {
        entries.push({
          keyName: key,
          name: metricTitles[key] || key.toUpperCase(),
          value: metrics[key],
        })
      }
    })

    // Other numeric metrics in metrics object
    Object.keys(metrics).forEach((key) => {
      if (
        !primaryMetricKeys.includes(key) &&
        typeof metrics[key] === 'number' &&
        key !== 'confusion_matrix'
      ) {
        entries.push({
          keyName: key,
          name: metricTitles[key] || key.replace(/_/g, ' ').toUpperCase(),
          value: metrics[key],
        })
      }
    })

    return entries
  }, [metrics, primaryMetricKeys, metricTitles])

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Header Info Banner */}
      <ModelInfoSummary
        algorithm={algorithm}
        problemType={problemType}
        targetColumn={targetColumn}
        durationMs={durationMs}
        featureCount={featureNames.length}
        modelId={modelId}
        onAskAI={handleAskAI}
      />

      {/* Quick AI QA Suggestions Bar */}
      <div className="p-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text-primary)]">
          <IoBulbSharp className="w-4 h-4 text-[#eab308]" />
          <span>AI Model QA Advisor:</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleAskAI(`Berikan diagnosis lengkap performa model ${algorithm} berdasarkan metrik evaluasi yang diperoleh.`)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--color-surface-raised)] hover:bg-[var(--color-border)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] text-xs font-medium border border-[var(--color-border)] cursor-pointer transition-all"
          >
            <LuSparkles className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            <span>Diagnosis Model</span>
          </button>

          <button
            type="button"
            onClick={() => handleAskAI(`Berikan rekomendasi hyperparameter tuning spesifik untuk meningkatkan performa model ${algorithm}.`)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--color-surface-raised)] hover:bg-[var(--color-border)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] text-xs font-medium border border-[var(--color-border)] cursor-pointer transition-all"
          >
            <LuSparkles className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            <span>Saran Hyperparameter</span>
          </button>

          <button
            type="button"
            onClick={() => handleAskAI(`Apakah ada indikasi overfitting/underfitting atau class imbalance pada model ${algorithm} ini, dan bagaimana solusinya?`)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--color-surface-raised)] hover:bg-[var(--color-border)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] text-xs font-medium border border-[var(--color-border)] cursor-pointer transition-all"
          >
            <LuSparkles className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            <span>Deteksi Overfitting</span>
          </button>
        </div>
      </div>

      {/* Quantitative Metric Cards */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-xs font-semibold text-[var(--color-text-secondary)] uppercase tracking-wider">
            Metrik Evaluasi Kuantitatif
          </h4>
          <span className="text-[11px] text-[var(--color-text-tertiary)]">
            {isClassification ? 'Klasifikasi' : 'Regresi'} Metric Suite
          </span>
        </div>

        {availableMetricEntries.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {availableMetricEntries.map(({ keyName, name, value }) => (
              <MetricCard
                key={keyName}
                keyName={keyName}
                name={name}
                value={value}
                problemType={problemType}
              />
            ))}
          </div>
        ) : (
          <div className="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-center text-xs text-[var(--color-text-tertiary)]">
            Tidak ada data metrik kuantitatif.
          </div>
        )}
      </div>

      {/* Visual Plots Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Base64 Plots Gallery */}
        <div className={confusionMatrix ? 'lg:col-span-1' : 'lg:col-span-2'}>
          <PlotVisualizer plots={plots} problemType={problemType} />
        </div>

        {/* Numeric Confusion Matrix Heatmap Fallback / Detail */}
        {confusionMatrix && Array.isArray(confusionMatrix) && (
          <div className="lg:col-span-1">
            <ConfusionMatrixHeatmap matrix={confusionMatrix} />
          </div>
        )}
      </div>

      {/* Feature List & Actions Footer */}
      <div className="p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] flex flex-wrap items-center justify-between gap-4">
        {featureNames.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto max-w-full text-xs text-[var(--color-text-secondary)]">
            <LuLayers className="w-4 h-4 text-[var(--color-primary)] shrink-0" />
            <span className="font-medium shrink-0">Fitur Terpakai ({featureNames.length}):</span>
            <div className="flex items-center gap-1 overflow-x-auto py-1">
              {featureNames.slice(0, 8).map((feat) => (
                <span
                  key={feat}
                  className="px-2 py-0.5 rounded bg-[var(--color-surface-raised)] border border-[var(--color-border-subtle)] font-mono text-[11px] whitespace-nowrap"
                >
                  {feat}
                </span>
              ))}
              {featureNames.length > 8 && (
                <span className="text-[11px] text-[var(--color-text-tertiary)] italic">
                  +{featureNames.length - 8} lainnya
                </span>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <button
            type="button"
            onClick={() => handleAskAI(`Berikan analisis Model QA untuk model ${algorithm} dengan metrik ${JSON.stringify(metrics)}`)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--color-surface-raised)] hover:bg-[var(--color-border)] text-[var(--color-text-primary)] text-xs font-medium border border-[var(--color-border)] cursor-pointer transition-all"
          >
            <IoBulbSharp className="w-3.5 h-3.5 text-[#eab308]" />
            <span>Tanya AI</span>
          </button>

          {onExport && (
            <button
              type="button"
              onClick={onExport}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)] text-xs font-medium cursor-pointer shadow-xs transition-all"
            >
              <LuDownload className="w-3.5 h-3.5" />
              <span>Export Model</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
