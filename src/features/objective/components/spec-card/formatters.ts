import type { PlannedStep } from '../../../../types'
import { cleanTechniqueName } from '../../../pipeline/components/step-card/formatters'

export interface StepCategoryMeta {
  label: string
  color: string
  bgColor: string
}

export function getStepCategoryMeta(stepType: string, stepName: string = ''): StepCategoryMeta {
  const typeLower = stepType.toLowerCase()
  const nameLower = stepName.toLowerCase()

  if (typeLower === 'load_data' || nameLower.includes('load') || nameLower.includes('muat')) {
    return { label: 'Pemuatan Data', color: 'var(--color-info)', bgColor: 'var(--color-info-subtle)' }
  }
  if (
    typeLower.includes('drop') ||
    typeLower.includes('clean') ||
    typeLower.includes('filter') ||
    nameLower.includes('buang') ||
    nameLower.includes('drop') ||
    nameLower.includes('pembersihan')
  ) {
    return { label: 'Pembersihan', color: 'var(--color-warning)', bgColor: 'var(--color-warning-subtle)' }
  }
  if (typeLower.includes('imput') || typeLower.includes('missing') || nameLower.includes('imput')) {
    return { label: 'Imputasi', color: 'var(--color-accent)', bgColor: 'var(--color-accent-subtle)' }
  }
  if (typeLower.includes('encod') || nameLower.includes('encod')) {
    return { label: 'Encoding', color: 'var(--color-info)', bgColor: 'var(--color-info-subtle)' }
  }
  if (typeLower.includes('scal') || typeLower.includes('normaliz') || nameLower.includes('scal') || nameLower.includes('normalis')) {
    return { label: 'Scaling', color: 'var(--color-accent)', bgColor: 'var(--color-accent-subtle)' }
  }
  if (typeLower.includes('split') || nameLower.includes('split') || nameLower.includes('pemisahan')) {
    return { label: 'Splitting', color: 'var(--color-info)', bgColor: 'var(--color-info-subtle)' }
  }
  if (typeLower === 'model_comparison' || nameLower.includes('perbandingan')) {
    return { label: 'Perbandingan', color: 'var(--color-primary)', bgColor: 'var(--color-primary-subtle)' }
  }
  if (typeLower === 'training' || nameLower.includes('latih') || nameLower.includes('train')) {
    return { label: 'Pelatihan', color: 'var(--color-primary)', bgColor: 'var(--color-primary-subtle)' }
  }
  if (typeLower.includes('evaluat') || nameLower.includes('evaluasi')) {
    return { label: 'Evaluasi', color: 'var(--color-success)', bgColor: 'var(--color-success-subtle)' }
  }
  if (typeLower.includes('feature') || nameLower.includes('fitur')) {
    return { label: 'Feature Engineering', color: 'var(--color-accent)', bgColor: 'var(--color-accent-subtle)' }
  }
  return { label: 'Transformasi', color: 'var(--color-primary)', bgColor: 'var(--color-primary-subtle)' }
}

export function extractStepColumns(step: PlannedStep): string {
  if (step.columns_affected && step.columns_affected.length > 0) {
    return step.columns_affected.join(', ')
  }

  if (step.parameters && step.parameters.length > 0) {
    const colParam = step.parameters.find(
      (p) => p.key === 'column' || p.key === 'columns' || p.key === 'target_column',
    )
    if (colParam && colParam.value) {
      return String(colParam.value)
    }
  }

  const text = `${step.recommended_technique || ''} ${step.reason || ''}`
  const bracketMatch = text.match(/\[([^[\]]+)\]/)
  if (bracketMatch && bracketMatch[1]) {
    const cols = bracketMatch[1]
      .split(',')
      .map((s) => s.replace(/['"`]/g, '').trim())
      .filter(Boolean)
    if (cols.length > 0) return cols.join(', ')
  }

  const quotesMatch = text.match(/kolom\s+['"]?([a-zA-Z0-9_]+)['"]?(?:\s*(?:dan|,)\s*['"]?([a-zA-Z0-9_]+)['"]?)?/i)
  if (quotesMatch) {
    const extracted = [quotesMatch[1], quotesMatch[2]].filter(Boolean)
    if (extracted.length > 0) return extracted.join(', ')
  }

  const typeLower = step.step_type.toLowerCase()
  if (typeLower === 'load_data') return 'Semua Kolom Dataset'
  if (typeLower.includes('split')) return 'Fitur & Target Kolom'
  if (typeLower === 'model_comparison') return 'Seluruh Fitur Latih'
  if (typeLower === 'training') return 'Seluruh Fitur Latih'
  if (typeLower.includes('evaluat')) return 'Target & Hasil Prediksi'

  return 'Kolom Relevan'
}

function stripColumnMentions(technique: string): string {
  let cleaned = technique
  // Remove "untuk ['col']" or "untuk kolom X"
  cleaned = cleaned.replace(/\s+untuk\s+\[[^\]]+\]/gi, '')
  cleaned = cleaned.replace(/\s+untuk\s+kolom\s+['"]?[a-zA-Z0-9_]+['"]?/gi, '')
  // Remove "for ['col']" or "for column X"
  cleaned = cleaned.replace(/\s+for\s+\[[^\]]+\]/gi, '')
  cleaned = cleaned.replace(/\s+for\s+column\s+['"]?[a-zA-Z0-9_]+['"]?/gi, '')
  // Remove bracketed column lists at the end
  cleaned = cleaned.replace(/\s*\[[^\]]+\]\s*$/g, '')
  return cleaned.trim()
}

export function extractStepTechnique(step: PlannedStep): string {
  if (step.recommended_technique) {
    const cleaned = cleanTechniqueName(step.recommended_technique)
    return stripColumnMentions(cleaned)
  }
  if (step.step_type === 'load_data') return 'Load CSV Data'
  if (step.step_type === 'model_comparison') return '5-Fold Cross Validation'
  if (step.step_type === 'training') return 'Model Training Fit'
  if (step.step_type === 'evaluation') return 'Classification / Regression Metrics'
  if (step.step_type === 'train_test_split' || step.step_type === 'split_data') return 'Train/Test Split (80/20)'
  return step.step_name
}

export function extractStepReason(step: PlannedStep): string {
  return step.technique_reason || step.reason || 'Langkah esensial dalam alur machine learning.'
}
