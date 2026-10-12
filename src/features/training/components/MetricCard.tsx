// filepath: src/features/training/components/MetricCard.tsx
import { LuTarget, LuTrendingUp, LuActivity, LuPercent, LuScale } from 'react-icons/lu'

export interface MetricCardProps {
  name: string
  keyName: string
  value: number | string | null | undefined
  description?: string
  problemType?: 'classification' | 'regression' | string
}

export function MetricCard({
  name,
  keyName,
  value,
  description,
  problemType = 'classification',
}: MetricCardProps) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return null
  }

  const numVal = typeof value === 'number' ? value : parseFloat(String(value))
  const isNumeric = !Number.isNaN(numVal)

  // Determine standard score range formatting
  const isPercentageMetric = ['accuracy', 'precision', 'recall', 'f1', 'r2', 'roc_auc'].includes(
    keyName.toLowerCase()
  )

  const formattedValue = isNumeric
    ? isPercentageMetric
      ? `${(numVal * 100).toFixed(1)}%`
      : numVal.toFixed(4)
    : String(value)

  // Subtitle/badge quality indicator
  let qualityBadge: { text: string; colorClass: string } | null = null

  if (isNumeric && isPercentageMetric) {
    if (numVal >= 0.9) {
      qualityBadge = { text: 'Excellent', colorClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' }
    } else if (numVal >= 0.75) {
      qualityBadge = { text: 'Good', colorClass: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20' }
    } else if (numVal >= 0.6) {
      qualityBadge = { text: 'Moderate', colorClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' }
    } else {
      qualityBadge = { text: 'Low', colorClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' }
    }
  }

  // Choose icon based on metric
  const getIcon = () => {
    switch (keyName.toLowerCase()) {
      case 'accuracy':
        return <LuTarget className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
      case 'precision':
        return <LuActivity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
      case 'recall':
        return <LuTrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
      case 'f1':
      case 'f1_score':
        return <LuActivity className="w-4 h-4 text-teal-600 dark:text-teal-400" />
      case 'r2':
      case 'r2_score':
        return <LuPercent className="w-4 h-4 text-amber-600 dark:text-amber-400" />
      case 'mae':
      case 'mse':
      case 'rmse':
        return <LuScale className="w-4 h-4 text-rose-600 dark:text-rose-400" />
      default:
        return <LuActivity className="w-4 h-4 text-[var(--color-text-tertiary)]" />
    }
  }

  const defaultDescriptions: Record<string, string> = {
    accuracy: 'Rasio prediksi benar terhadap total sampel data evaluasi.',
    precision: 'Proporsi sampel positif yang benar dari seluruh prediksi positif.',
    recall: 'Proporsi sampel positif asli yang berhasil terdeteksi model.',
    f1: 'Harmonic mean antara Precision dan Recall (keseimbangan klasifikasi).',
    roc_auc: 'Kemampuan model membedakan antar kelas (Area Under ROC Curve).',
    r2: `Koefisien determinasi; proporsi varians target (${problemType}) yang dijelaskan model.`,
    mae: 'Rata-rata kesalahan mutlak antara nilai sebenarnya dan prediksi.',
    mse: 'Rata-rata kuadrat kesalahan; sensitif terhadap akumulasi outlier.',
    rmse: 'Akar dari rata-rata kuadrat kesalahan (skala sama dengan target).',
  }

  const tooltipText = description || defaultDescriptions[keyName.toLowerCase()] || `${name} score`

  return (
    <div className="flex flex-col justify-between p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-primary)] transition-all shadow-xs">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-[var(--color-surface-raised)] border border-[var(--color-border-subtle)]">
            {getIcon()}
          </div>
          <span className="text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wider">
            {name}
          </span>
        </div>
        {qualityBadge && (
          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${qualityBadge.colorClass}`}>
            {qualityBadge.text}
          </span>
        )}
      </div>

      <div className="my-1">
        <div className="text-2xl font-bold text-[var(--color-text-primary)] tracking-tight">
          {formattedValue}
        </div>
      </div>

      {/* Progress bar gauge for percentage / 0-1 metrics */}
      {isNumeric && isPercentageMetric && (
        <div className="w-full bg-[var(--color-surface-raised)] h-1.5 rounded-full overflow-hidden mt-2">
          <div
            className="h-full rounded-full transition-all duration-500 bg-[var(--color-primary)]"
            style={{ width: `${Math.min(Math.max(numVal * 100, 0), 100)}%` }}
          />
        </div>
      )}

      {tooltipText && (
        <p className="text-[11px] text-[var(--color-text-tertiary)] mt-2 line-clamp-2 leading-relaxed">
          {tooltipText}
        </p>
      )}
    </div>
  )
}
