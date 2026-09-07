// filepath: src/types/algorithms.ts

export type AlgorithmCategory =
  | 'classification'
  | 'regression'
  | 'clustering'
  | 'time_series'
  | 'anomaly_detection'
  | 'recommendation'

export type AlgorithmType =
  // Classification
  | 'knn'
  | 'naive_bayes'
  | 'decision_tree'
  | 'random_forest'
  | 'logistic_regression'
  | 'svm'
  | 'xgboost'
  | 'mlp_classifier'
  // Regression
  | 'linear_regression'
  | 'decision_tree_regressor'
  | 'random_forest_regressor'
  | 'svr'
  | 'xgboost_regressor'
  | 'mlp_regressor'
  // Clustering
  | 'kmeans'
  | 'hierarchical'
  | 'dbscan'
  | 'gmm'
  // Time Series
  | 'arima'
  | 'prophet'
  // Anomaly Detection
  | 'isolation_forest'
  // Recommendation
  | 'collaborative_filtering'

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
  // ─── Classification ──────────────────────────────────────────────────────────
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

  // ─── Regression ─────────────────────────────────────────────────────────────
  linear_regression: {
    id: 'linear_regression',
    name: 'Linear Regression',
    category: 'regression',
    description: 'Regresi linier klasik dengan regularisasi (Ridge/Lasso). Interpratabel untuk estimasi tren linier.',
    icon: 'LineChart',
    sklearnClass: 'sklearn.linear_model.LinearRegression',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  decision_tree_regressor: {
    id: 'decision_tree_regressor',
    name: 'Decision Tree Regressor',
    category: 'regression',
    description: 'Pohon keputusan untuk target kontinuitas numerik.',
    icon: 'GitFork',
    sklearnClass: 'sklearn.tree.DecisionTreeRegressor',
    requiresScaling: false,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  random_forest_regressor: {
    id: 'random_forest_regressor',
    name: 'Random Forest Regressor',
    category: 'regression',
    description: 'Ensemble pohon regresi dengan estimasi nilai kontinu yang stabil dan tahan terhadap outlier.',
    icon: 'TreeDeciduous',
    sklearnClass: 'sklearn.ensemble.RandomForestRegressor',
    requiresScaling: false,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  svr: {
    id: 'svr',
    name: 'Support Vector Regressor (SVR)',
    category: 'regression',
    description: 'Regresi berbasis margin epsilon-insensitive untuk fungsi kontinu non-linier.',
    icon: 'Activity',
    sklearnClass: 'sklearn.svm.SVR',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  xgboost_regressor: {
    id: 'xgboost_regressor',
    name: 'XGBoost Regressor',
    category: 'regression',
    description: 'Gradient boosting regressor presisi tinggi untuk data tabular.',
    icon: 'Zap',
    sklearnClass: 'xgboost.XGBRegressor',
    requiresScaling: false,
    handlesCategoricalNatively: true,
    availability: 'stable',
  },
  mlp_regressor: {
    id: 'mlp_regressor',
    name: 'Neural Network (MLP Regressor)',
    category: 'regression',
    description: 'Multi-Layer Perceptron regressor untuk pemodelan non-linier kompleks pada target kuantitatif kontinu.',
    icon: 'BrainCircuit',
    sklearnClass: 'sklearn.neural_network.MLPRegressor',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },

  // ─── Clustering ─────────────────────────────────────────────────────────────
  kmeans: {
    id: 'kmeans',
    name: 'K-Means Clustering',
    category: 'clustering',
    description: 'Pengelompokan data berbasis jarak Euclidean ke k-centroid terdekat.',
    icon: 'Circles',
    sklearnClass: 'sklearn.cluster.KMeans',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  hierarchical: {
    id: 'hierarchical',
    name: 'Hierarchical Clustering',
    category: 'clustering',
    description: 'Clustering hirarkis agglomerative berbentuk pohon dendrogram.',
    icon: 'GitMerge',
    sklearnClass: 'sklearn.cluster.AgglomerativeClustering',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  dbscan: {
    id: 'dbscan',
    name: 'DBSCAN',
    category: 'clustering',
    description: 'Clustering berbasis kepadatan (density-based) untuk menemukan klaster acak dan mendeteksi noise.',
    icon: 'ScatterPlot',
    sklearnClass: 'sklearn.cluster.DBSCAN',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },
  gmm: {
    id: 'gmm',
    name: 'Gaussian Mixture Models (GMM)',
    category: 'clustering',
    description: 'Probabilistic soft clustering dengan campuran distribusi Gaussian.',
    icon: 'Layers',
    sklearnClass: 'sklearn.mixture.GaussianMixture',
    requiresScaling: true,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },

  // ─── Time Series ────────────────────────────────────────────────────────────
  arima: {
    id: 'arima',
    name: 'ARIMA / SARIMAX',
    category: 'time_series',
    description: 'Model deret waktu statistik klasik untuk tren dan musiman.',
    icon: 'Clock',
    sklearnClass: 'statsmodels.tsa.statespace.sarimax.SARIMAX',
    requiresScaling: false,
    handlesCategoricalNatively: false,
    availability: 'experimental',
  },
  prophet: {
    id: 'prophet',
    name: 'Prophet (Meta)',
    category: 'time_series',
    description: 'Model deret waktu Meta untuk pola musiman harian/mingguan.',
    icon: 'Calendar',
    sklearnClass: 'prophet.Prophet',
    requiresScaling: false,
    handlesCategoricalNatively: true,
    availability: 'experimental',
  },

  // ─── Anomaly Detection ───────────────────────────────────────────────────────
  isolation_forest: {
    id: 'isolation_forest',
    name: 'Isolation Forest',
    category: 'anomaly_detection',
    description: 'Deteksi anomali/pencilan unsupervised berbasis isolasi acak.',
    icon: 'AlertTriangle',
    sklearnClass: 'sklearn.ensemble.IsolationForest',
    requiresScaling: false,
    handlesCategoricalNatively: false,
    availability: 'stable',
  },

  // ─── Recommendation ─────────────────────────────────────────────────────────
  collaborative_filtering: {
    id: 'collaborative_filtering',
    name: 'Collaborative Filtering',
    category: 'recommendation',
    description: 'Sistem rekomendasi matriks faktorisasi user/item.',
    icon: 'ThumbsUp',
    sklearnClass: 'scikit-surprise.SVD',
    requiresScaling: true,
    handlesCategoricalNatively: true,
    availability: 'beta',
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
