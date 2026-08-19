---
id: algorithm.classification.naive-bayes
version: 2
owner: system
self_learning: true
---

# Naive Bayes Classifier

## Overview
Probabilistic classifier family based on Bayes' theorem with the naive independence assumption between features. Extremely fast, memory-efficient, and effective for categorical data, text, and high-dimensional sparse data.

## Variants

| Variant | Class | Best For |
|---|---|---|
| GaussianNB | `sklearn.naive_bayes.GaussianNB` | Continuous numeric features with approximately Gaussian distribution |
| MultinomialNB | `sklearn.naive_bayes.MultinomialNB` | Count/frequency features (text classification, TF-IDF) |
| BernoulliNB | `sklearn.naive_bayes.BernoulliNB` | Binary features (0/1) |
| ComplementNB | `sklearn.naive_bayes.ComplementNB` | Text classification with imbalanced classes |

## When to Use
- Text classification (spam detection, sentiment analysis, document categorization).
- Data with many categorical features.
- Large datasets — NB is very fast and scalable.
- Quick baseline before complex models.
- High-dimensional / sparse data (TF-IDF vectors).
- Small datasets — needs very little data to estimate probabilities.
- Real-time prediction — inference is extremely fast.

## When NOT to Use
- Features are strongly correlated — the independence assumption is heavily violated.
- Numeric features far from Gaussian distribution (for GaussianNB — use another variant or model).
- Complex, non-linear decision boundaries required.
- Well-calibrated prediction probabilities needed — NB probabilities tend to be extreme (near 0 or 1).

## Prerequisites
- **GaussianNB**: Numeric features. Scaling not required but approximately Gaussian distribution helps.
- **MultinomialNB**: Features must be non-negative (counts / TF-IDF). Negative values will error.
- **BernoulliNB**: Binary 0/1 features.
- **Missing values**: Must be handled — sklearn NB does not support NaN.
- **Encoding**: Categoricals must be encoded. GaussianNB → OrdinalEncoder; MultinomialNB → OneHotEncoder or count-based.

## Hyperparameters

### GaussianNB

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `var_smoothing` | `1e-9` | `1e-12` – `1e-1` | Numerical stability. Increase if very small variance exists. Tune on log-scale. |

### MultinomialNB

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `alpha` | `1.0` | `0.01` – `10.0` | Laplace smoothing. `1.0` = standard. Decrease for large vocabularies. |
| `fit_prior` | `True` | `True`, `False` | `True` = learn class prior from data. `False` = uniform prior. |

## Code Template

### Basic Training & Evaluation (GaussianNB)

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import GaussianNB
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

model = GaussianNB()
model.fit(X_train, y_train)

y_pred = model.predict(X_test)

accuracy = accuracy_score(y_test, y_pred)
print(f"Accuracy: {accuracy:.4f}")
print("\nClassification Report:")
print(classification_report(y_test, y_pred))
print("\nConfusion Matrix:")
print(confusion_matrix(y_test, y_pred))

results = {
    "algorithm": "Gaussian Naive Bayes",
    "accuracy": round(accuracy, 4),
    "report": classification_report(y_test, y_pred, output_dict=True)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### With Cross-Validation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import cross_val_score
from sklearn.naive_bayes import GaussianNB

X = df.drop(columns=[target_col])
y = df[target_col]

model = GaussianNB()
scores = cross_val_score(model, X, y, cv=5, scoring='accuracy')

print(f"CV Accuracy: {scores.mean():.4f} (+/- {scores.std():.4f})")
print(f"Per-fold scores: {[round(s, 4) for s in scores]}")
```

### Hyperparameter Tuning

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split, GridSearchCV
from sklearn.naive_bayes import GaussianNB
from sklearn.metrics import classification_report, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

param_grid = {
    'var_smoothing': [1e-12, 1e-10, 1e-9, 1e-8, 1e-6, 1e-4, 1e-2]
}

grid = GridSearchCV(
    GaussianNB(),
    param_grid,
    cv=5,
    scoring='accuracy',
    n_jobs=-1
)
grid.fit(X_train, y_train)

print(f"Best params: {grid.best_params_}")
print(f"Best CV score: {grid.best_score_:.4f}")

y_pred = grid.predict(X_test)
accuracy = accuracy_score(y_test, y_pred)
print(f"Test Accuracy: {accuracy:.4f}")
print("\nClassification Report:")
print(classification_report(y_test, y_pred))

results = {
    "algorithm": "Naive Bayes (Tuned)",
    "best_params": {k: str(v) for k, v in grid.best_params_.items()},
    "best_cv_score": round(grid.best_score_, 4),
    "test_accuracy": round(accuracy, 4),
    "report": classification_report(y_test, y_pred, output_dict=True)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **Accuracy**: Primary metric when classes are balanced.
- **Precision / Recall / F1**: Required for imbalanced data.
- **Confusion Matrix**: Identify misclassification patterns.
- **Log Loss**: Useful if prediction probabilities matter (but NB probabilities are often poorly calibrated).

## Common Pitfalls
1. **Independence assumption violated** — strongly correlated features degrade performance. Not fatal but suboptimal.
2. **GaussianNB on non-Gaussian data** — consider MultinomialNB or a different model.
3. **MultinomialNB with negative values** — will error. Ensure features are non-negative.
4. **Zero frequency problem** — unseen feature values in training set. Solve with Laplace smoothing (`alpha > 0`).
5. **Trusting raw NB probabilities** — probabilities are often extreme. Use CalibratedClassifierCV if calibrated probabilities are needed.
6. **Wrong variant selected** — GaussianNB for continuous numeric, MultinomialNB for counts/text, BernoulliNB for binary.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | Ideal — NB needs very little data for estimation. |
| Medium | 1k–100k | Excellent performance, very fast. |
| Large | 100k–1M | Still very fast. One of the fastest algorithms. |
| Very Large | > 1M | Remains efficient. NB scales linearly with sample count. |
