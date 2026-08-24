// filepath: src/shared/utils/plotUtils.ts

/** Readable display titles for known plot keys / step types */
export const PLOT_TITLE_MAP: Record<string, string> = {
  confusion_matrix: 'Confusion Matrix',
  plot_confusion_matrix: 'Confusion Matrix',
  roc_curve: 'ROC Curve',
  plot_roc_curve: 'ROC Curve',
  precision_recall_curve: 'Precision-Recall Curve',
  plot_pr_curve: 'Precision-Recall Curve',
  feature_importance: 'Feature Importance',
  plot_feature_importance: 'Feature Importance',
  residuals: 'Residuals Plot',
  plot_residuals: 'Residuals Plot',
  plot_prediction_vs_actual: 'Prediksi vs Aktual',
  prediction_vs_actual: 'Prediksi vs Aktual',
}

export function plotTitle(key: string): string {
  return PLOT_TITLE_MAP[key] ?? key.replace(/_/g, ' ')
}

/** Ensure raw string is always a valid data-URI or URL */
export function formatImgSrc(raw: string): string {
  if (!raw) return ''
  if (raw.startsWith('data:image') || raw.startsWith('http://') || raw.startsWith('https://'))
    return raw
  return `data:image/png;base64,${raw}`
}

export interface PlotEntry {
  key: string
  title: string
  url: string
}

/**
 * Normalize any shape that plots can arrive in from the kernel:
 *   - string[]  (array of base64 / data-URIs, ordered by execution)
 *   - Record<string, string>  (named map from evaluation step)
 *   - null / undefined / empty
 *
 * Returns a stable PlotEntry[] for rendering.
 */
export function normalizePlots(
  plots: string[] | Record<string, string> | unknown | undefined | null,
): PlotEntry[] {
  if (!plots) return []

  if (Array.isArray(plots)) {
    return plots
      .filter(Boolean)
      .map((url, idx) => ({
        key: `plot_${idx + 1}`,
        title: `Plot ${idx + 1}`,
        url: formatImgSrc(String(url)),
      }))
  }

  if (typeof plots === 'object') {
    return Object.entries(plots as Record<string, string>)
      .filter(([, url]) => Boolean(url))
      .map(([key, url]) => ({
        key,
        title: plotTitle(key),
        url: formatImgSrc(String(url)),
      }))
  }

  return []
}

/** True when plots has at least one valid entry */
export function hasAnyPlot(
  plots: string[] | Record<string, string> | unknown | undefined | null,
): boolean {
  return normalizePlots(plots).length > 0
}
