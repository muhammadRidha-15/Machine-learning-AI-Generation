---
id: algorithm.classification.decision-tree
version: 2
owner: system
self_learning: true
---

# Decision Tree Classifier

## Overview
Builds a tree-shaped model by recursively splitting data on the feature that maximizes information gain (Gini impurity / entropy). Highly interpretable, handles non-linear patterns, and requires no feature scaling. Prone to overfitting without pruning.

## When to Use
- Interpretability is important — user needs to understand WHY the model decided.
- Mixed numeric and categorical data (after encoding).
- Non-linear patterns and feature interactions.
- Baseline before ensembles (Random Forest / XGBoost).
- Small to medium datasets.
- Binary or multiclass classification.

## When NOT to Use
- High accuracy needed on complex data — single tree usually loses to ensembles.
- Data with heavy noise — trees are very sensitive to outliers and noise.
- Highly imbalanced classes without handling.
- Model stability required — small data changes can produce very different trees.
- Large datasets with many features — tends to overfit without aggressive pruning.

## Prerequisites
- **Scaling NOT required** — tree splits are threshold-based, not distance-based.
- **Encoding required**: Categoricals must be encoded (OrdinalEncoder preferred for tree-based — preserves ordinality).
- **Missing values**: Must be handled — sklearn DecisionTree does not support NaN.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `max_depth` | `None` | 3–20 | **Most important for preventing overfitting.** `None` = grow until pure leaves (overfits). Start 5–10. |
| `min_samples_split` | 2 | 2–50 | Minimum samples to split a node. Increase to prevent overfitting. |
| `min_samples_leaf` | 1 | 1–20 | Minimum samples in a leaf. Increase for smoother predictions. |
| `criterion` | `'gini'` | `'gini'`, `'entropy'`, `'log_loss'` | Gini is faster. Entropy tends to produce more balanced trees. Difference is usually small. |
| `max_features` | `None` | `'sqrt'`, `'log2'`, `None`, int | Features considered per split. `None` = all features. |
| `class_weight` | `None` | `None`, `'balanced'` | `'balanced'` for imbalanced data — auto-adjusts class weights. |

## Code Template

### Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeClassifier
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

model = DecisionTreeClassifier(
    max_depth=10,
    min_samples_split=5,
    min_samples_leaf=2,
    criterion='gini',
    random_state=42
)
model.fit(X_train, y_train)

y_pred = model.predict(X_test)

accuracy = accuracy_score(y_test, y_pred)
print(f"Accuracy: {accuracy:.4f}")
print("\nClassification Report:")
print(classification_report(y_test, y_pred))
print("\nConfusion Matrix:")
print(confusion_matrix(y_test, y_pred))

# Feature importance
importances = model.feature_importances_
feat_imp = sorted(zip(X.columns, importances), key=lambda x: x[1], reverse=True)
print("\nTop 10 Feature Importance:")
for feat, imp in feat_imp[:10]:
    print(f"  {feat}: {imp:.4f}")

results = {
    "algorithm": "Decision Tree",
    "accuracy": round(accuracy, 4),
    "max_depth_used": model.get_depth(),
    "n_leaves": model.get_n_leaves(),
    "feature_importance": {feat: round(imp, 4) for feat, imp in feat_imp[:10]},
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
from sklearn.tree import DecisionTreeClassifier

X = df.drop(columns=[target_col])
y = df[target_col]

model = DecisionTreeClassifier(max_depth=10, min_samples_split=5, random_state=42)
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
from sklearn.tree import DecisionTreeClassifier
from sklearn.metrics import classification_report, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

param_grid = {
    'max_depth': [3, 5, 7, 10, 15, None],
    'min_samples_split': [2, 5, 10, 20],
    'min_samples_leaf': [1, 2, 5, 10],
    'criterion': ['gini', 'entropy']
}

grid = GridSearchCV(
    DecisionTreeClassifier(random_state=42),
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
    "algorithm": "Decision Tree (Tuned)",
    "best_params": grid.best_params_,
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
- **Confusion Matrix**: Error pattern per class.
- **Feature Importance**: `model.feature_importances_` for interpretation.
- **Tree Depth & Leaves**: Monitor `get_depth()` and `get_n_leaves()` — too deep = overfit.

## Common Pitfalls
1. **No pruning (max_depth=None)** — tree grows to pure leaves and severely overfits. ALWAYS set `max_depth`.
2. **Overfitting on noise** — single tree is very sensitive. Use `min_samples_leaf >= 2`.
3. **Instability** — small data changes produce very different trees. Consider Random Forest instead.
4. **Not setting random_state** — non-deterministic if features have equal information gain.
5. **Ignoring class_weight on imbalanced data** — tree biases toward majority class. Use `class_weight='balanced'`.
6. **OneHotEncoder for high-cardinality categoricals** — tree must split many times. Use OrdinalEncoder or target encoding.

## Dataset Size Guidelines

| Size | Rows | Recommendation |
|---|---|---|
| Small | < 1k | OK but high overfit risk. Limit `max_depth` to 3–5. |
| Medium | 1k–50k | Ideal. Set `max_depth` 5–15. |
| Large | 50k–500k | Still OK but consider Random Forest for better accuracy. |
| Very Large | > 500k | Use ensembles (RF / XGBoost) for better performance. |
