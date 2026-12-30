import { expect, it } from 'vitest'
import { getAlgorithmStrategyError } from './algorithmStrategy'

it('accepts the five core models and their known aliases', () => {
  for (const name of ['XGBoost', 'Random Forest', 'Logistic Regression', 'Support Vector Machine (SVM)', 'Neural Network (MLP Classifier)', 'Random Forest Classifier', 'SVC', 'MLP']) {
    expect(getAlgorithmStrategyError(name, 'single', [])).toBeNull()
  }
})

it('rejects removed algorithms in single and multi mode', () => {
  for (const name of ['K-Nearest Neighbor (KNN)', 'Naive Bayes', 'Decision Tree', 'Gradient Boosting Classifier', 'LightGBM', 'CatBoost']) {
    expect(getAlgorithmStrategyError(name, 'single', [])).toContain('tidak lagi didukung')
  }
  const multiError = getAlgorithmStrategyError('XGBoost', 'multi', ['XGBoost', 'Decision Tree'])
  expect(multiError).toContain('Decision Tree')
  expect(multiError).toContain('tidak lagi didukung')
})

it('requires at least two valid candidates in multi mode', () => {
  expect(getAlgorithmStrategyError('XGBoost', 'multi', ['XGBoost'])).toContain('minimal 2 kandidat')
  expect(getAlgorithmStrategyError('', 'single', [])).toContain('Pilih algoritma')
})
