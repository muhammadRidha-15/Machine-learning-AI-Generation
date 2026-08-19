---
id: algorithm.deep-learning.mlp
version: 1
owner: system
self_learning: true
---

# Multi-Layer Perceptron (MLP) / Neural Network

## Overview
MLP is a feedforward neural network with one or more hidden layers of neurons. Each neuron applies a non-linear activation function (ReLU, tanh) to a weighted sum of inputs. Capable of learning complex non-linear relationships. Sklearn provides `MLPClassifier` and `MLPRegressor` — no GPU required, suitable for small to medium datasets.

## Variants

| Variant | Class | Task |
|---|---|---|
| MLP Classifier | `sklearn.neural_network.MLPClassifier` | Classification (binary / multiclass) |
| MLP Regressor | `sklearn.neural_network.MLPRegressor` | Regression (continuous target) |

## When to Use
- Complex non-linear relationships that simpler models (linear, tree-based) cannot capture.
- Data with smooth, continuous decision boundaries.
- All features are numeric and scaled — MLP thrives on clean numeric data.
- Medium-sized datasets (1.000–100.000 rows).
- When tree-based models underperform and more modeling capacity is needed.

## When NOT to Use
- Small datasets (< 500 rows) — MLP overfits easily with insufficient data.
- Categorical-heavy data without proper encoding — tree-based models handle this better.
- Need interpretability — MLP is a black box.
- Need fast training — MLP training is slower than tree-based models.
- Very large datasets (> 500.000) — sklearn MLP does not use GPU. Consider deep learning frameworks.
- Data with many missing values or heavy noise — MLP is sensitive to data quality.

## Prerequisites
- **Mandatory scaling**: StandardScaler on ALL numeric features. MLP is EXTREMELY sensitive to feature scale — activations saturate on unscaled data, gradient descent fails.
- **Mandatory encoding**: All categorical features must be encoded (OneHotEncoder preferred for MLP).
- **Missing values**: Must be fully handled — MLP does not support NaN.
- **Clean data**: Remove or handle outliers — MLP is sensitive to extreme values.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `hidden_layer_sizes` | `(100,)` | `(50,)` to `(200, 100, 50)` | Tuple defining neurons per layer. Start with one layer. Add depth for complex patterns. |
| `activation` | `'relu'` | `'relu'`, `'tanh'`, `'logistic'` | `'relu'` is standard. `'tanh'` for small networks. |
| `solver` | `'adam'` | `'adam'`, `'sgd'`, `'lbfgs'` | `'adam'` for most cases. `'lbfgs'` for small datasets (< 1.000 rows). |
| `alpha` | `0.0001` | `1e-5` – `1.0` | L2 regularization strength. Increase to prevent overfitting. |
| `learning_rate_init` | `0.001` | `1e-4` – `0.1` | Initial learning rate for adam/sgd. Lower = slower but more stable. |
| `max_iter` | 200 | 200–2000 | Training epochs. Increase if ConvergenceWarning appears. |
| `early_stopping` | `False` | `True`, `False` | Stop training when validation score stops improving. Recommended to prevent overfitting. |
| `validation_fraction` | `0.1` | `0.1`–`0.2` | Fraction of training data for early stopping validation. |
| `batch_size` | `'auto'` | `'auto'`, 32–256 | Mini-batch size. `'auto'` = min(200, n_samples). |
| `random_state` | `None` | integer | Reproducibility. |

## Code Template

### MLP Classifier — Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

model = MLPClassifier(
    hidden_layer_sizes=(100, 50),
    activation='relu',
    solver='adam',
    alpha=0.001,
    max_iter=500,
    early_stopping=True,
    validation_fraction=0.1,
    random_state=42
)
model.fit(X_train, y_train)

y_pred = model.predict(X_test)

accuracy = accuracy_score(y_test, y_pred)
print(f"Accuracy: {accuracy:.4f}")
print(f"Training iterations: {model.n_iter_}")
print(f"Final training loss: {model.loss_:.6f}")
print("\nClassification Report:")
print(classification_report(y_test, y_pred))
print("\nConfusion Matrix:")
print(confusion_matrix(y_test, y_pred))

results = {
    "algorithm": "MLP Classifier",
    "accuracy": round(accuracy, 4),
    "hidden_layers": "(100, 50)",
    "n_iterations": model.n_iter_,
    "final_loss": round(model.loss_, 6),
    "report": classification_report(y_test, y_pred, output_dict=True)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### MLP Regressor — Basic Training & Evaluation

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPRegressor
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42
)

model = MLPRegressor(
    hidden_layer_sizes=(100, 50),
    activation='relu',
    solver='adam',
    alpha=0.001,
    max_iter=500,
    early_stopping=True,
    validation_fraction=0.1,
    random_state=42
)
model.fit(X_train, y_train)

y_pred = model.predict(X_test)

mse = mean_squared_error(y_test, y_pred)
rmse = np.sqrt(mse)
mae = mean_absolute_error(y_test, y_pred)
r2 = r2_score(y_test, y_pred)

print(f"R2 Score: {r2:.4f}")
print(f"RMSE: {rmse:.4f}")
print(f"MAE: {mae:.4f}")
print(f"Training iterations: {model.n_iter_}")
print(f"Final training loss: {model.loss_:.6f}")

results = {
    "algorithm": "MLP Regressor",
    "r2_score": round(r2, 4),
    "rmse": round(rmse, 4),
    "mae": round(mae, 4),
    "hidden_layers": "(100, 50)",
    "n_iterations": model.n_iter_,
    "final_loss": round(model.loss_, 6)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### Hyperparameter Tuning (Classifier)

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split, GridSearchCV
from sklearn.neural_network import MLPClassifier
from sklearn.metrics import classification_report, accuracy_score
import json

X = df.drop(columns=[target_col])
y = df[target_col]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

param_grid = {
    'hidden_layer_sizes': [(50,), (100,), (100, 50), (100, 50, 25)],
    'alpha': [0.0001, 0.001, 0.01],
    'learning_rate_init': [0.001, 0.01]
}

grid = GridSearchCV(
    MLPClassifier(
        activation='relu',
        solver='adam',
        max_iter=500,
        early_stopping=True,
        random_state=42
    ),
    param_grid,
    cv=3,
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
    "algorithm": "MLP Classifier (Tuned)",
    "best_params": {k: str(v) for k, v in grid.best_params_.items()},
    "best_cv_score": round(grid.best_score_, 4),
    "test_accuracy": round(accuracy, 4),
    "report": classification_report(y_test, y_pred, output_dict=True)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics

### Classification
- **Accuracy**: Primary metric for balanced classes.
- **Precision / Recall / F1-Score**: Required for imbalanced data.
- **Confusion Matrix**: Error pattern per class.
- **Training Loss Curve**: Monitor `model.loss_curve_` for convergence behavior.

### Regression
- **R2 Score**: Primary metric.
- **RMSE / MAE**: Error in target units.
- **Training Loss**: `model.loss_` — should decrease and stabilize.

## Common Pitfalls
1. **Not scaling features** — MLP REQUIRES scaled features. Without scaling, activations saturate and the model fails to learn. ALWAYS StandardScaler.
2. **ConvergenceWarning** — `max_iter` too low. Increase to 500–2000. Or enable `early_stopping=True`.
3. **Overfitting** — MLP overfits easily. Use `alpha > 0` (L2 regularization) and `early_stopping=True`.
4. **Hidden layers too deep** — sklearn MLP is not deep learning. 1–3 hidden layers are sufficient. More layers = slower and often worse.
5. **Not setting random_state** — MLP weights are randomly initialized. Results vary dramatically between runs.
6. **Using solver='lbfgs' on large data** — `lbfgs` loads all data in memory. Use `adam` for datasets > 1.000 rows.
7. **Tuning too many hyperparameters at once** — MLP has many knobs. Focus on `hidden_layer_sizes` and `alpha` first.
8. **No feature importance** — MLP does not provide feature importances. Use permutation importance if needed.

## Dataset Size Guidelines

| Dataset Size | Rows | Recommendation |
|---|---|---|
| Small | < 500 | High overfitting risk. Use simpler model (LR, DT) or heavy regularization. |
| Medium | 500–10.000 | Good range. 1–2 hidden layers, enable early_stopping. |
| Large | 10.000–100.000 | Works well. Consider deeper architecture (2–3 layers). |
| Very Large | > 100.000 | Sklearn MLP is CPU-only and slow. Consider tree-based models or deep learning frameworks. |
