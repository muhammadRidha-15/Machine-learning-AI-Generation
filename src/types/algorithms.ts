// filepath: src/types/algorithms.ts

export type AlgorithmCategory = 'classification'

export type AlgorithmType =
  | 'knn'
  | 'naive_bayes'
  | 'decision_tree'
  | 'random_forest'
  | 'logistic_regression'
  | 'svm'
  | 'xgboost'
  | 'mlp_classifier'

export interface AlgorithmMetadata {
  id: AlgorithmType
  name: string
  category: AlgorithmCategory
  description: string
  icon?: string
  sklearnClass?: string
  requiresScaling: boolean
  handlesCategoricalNatively: boolean
  availability: 'stable' | 'beta' | 'experimental'
}

export const ALGORITHMS: Record<AlgorithmType, AlgorithmMetadata> = {
  knn: {
    id: 'knn',
    name: 'K-Nearest Neighbor (KNN)',
    category: 'classification',
    description: 'Klasifikasi sederhana berbasis jarak tetangga terdekat. Cocok untuk dataset kecil dengan fitur numerik yang di-scale.',
    icon: 'Network',
    sklearnClass: 'sklearn.neighbors.KNeighborsClassifier',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  naive_bayes: {
    id: 'naive_bayes',
    name: 'Naive Bayes',
    category: 'classification',
    description: 'Algoritma probabilistik independen yang cepat. Sangat efektif untuk spam detection, analisis teks, dan data kategorikal.',
    icon: 'Binary',
    sklearnClass: 'sklearn.naive_bayes.GaussianNB',
    requiresScaling: false,
    handlesCategoricalNatively: true,
    availability: 'stable',
  },
  decision_tree: {
    id: 'decision_tree',
    name: 'Decision Tree',
    category: 'classification',
    description: 'Pohon keputusan yang mudah diinterpretasikan. Mampu menangani pola non-linier tanpa memerlukan scaling.',
    icon: 'GitFork',
    sklearnClass: 'sklearn.tree.DecisionTreeClassifier',
    requiresScaling: false,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  random_forest: {
    id: 'random_forest',
    name: 'Random Forest',
    category: 'classification',
    description: 'Ensemble bagging dari ratusan decision trees. Sangat robust, akurat, dan tidak mudah overfitting.',
    icon: 'TreeDeciduous',
    sklearnClass: 'sklearn.ensemble.RandomForestClassifier',
    requiresScaling: false,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  logistic_regression: {
    id: 'logistic_regression',
    name: 'Logistic Regression',
    category: 'classification',
    description: 'Model linier statistik klasik untuk klasifikasi biner dan multikelas dengan nilai probabilitas.',
    icon: 'TrendingUp',
    sklearnClass: 'sklearn.linear_model.LogisticRegression',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  svm: {
    id: 'svm',
    name: 'Support Vector Machine (SVM)',
    category: 'classification',
    description: 'Klasifikasi berbasis margin pemisah maksimal dengan kernel trick untuk data berdimensi tinggi.',
    icon: 'Shield',
    sklearnClass: 'sklearn.svm.SVC',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  xgboost: {
    id: 'xgboost',
    name: 'XGBoost / LightGBM',
    category: 'classification',
    description: 'Gradient boosting modern berkinerja dan berakurasi tinggi untuk data tabular skala sedang hingga besar.',
    icon: 'Zap',
    sklearnClass: 'xgboost.XGBClassifier',
    requiresScaling: false,
    handlesCategoricalNatively: true,
    availability: 'stable',
  },
  mlp_classifier: {
    id: 'mlp_classifier',
    name: 'Neural Network (MLP Classifier)',
    category: 'classification',
    description: 'Jaringan saraf tiruan Multi-Layer Perceptron untuk memodelkan hubungan non-linier kompleks pada klasifikasi.',
    icon: 'BrainCircuit',
    sklearnClass: 'sklearn.neural_network.MLPClassifier',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
}

export function getAlgorithmMetadata(idOrName: string): AlgorithmMetadata | undefined {
  const normalized = idOrName.toLowerCase().trim()
  return Object.values(ALGORITHMS).find(
    algo => algo.id === normalized || algo.name.toLowerCase() === normalized
  )
}

export function getAlgorithmsByCategory(category: AlgorithmCategory): AlgorithmMetadata[] {
  return Object.values(ALGORITHMS).filter(algo => algo.category === category)
}

export function getAvailableAlgorithms(): AlgorithmMetadata[] {
  return Object.values(ALGORITHMS).filter(algo => algo.availability === 'stable')
}
