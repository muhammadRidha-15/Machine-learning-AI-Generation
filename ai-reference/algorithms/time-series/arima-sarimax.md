---
id: algorithm.timeseries.arima-sarimax
version: 1
owner: system
self_learning: true
---

# ARIMA / SARIMAX Time Series

## Overview
ARIMA (AutoRegressive Integrated Moving Average) is a classical statistical model for univariate time series forecasting. It combines autoregression (AR), differencing for stationarity (I), and moving average (MA). SARIMAX extends ARIMA with seasonal components (S) and exogenous variables (X), making it suitable for data with repeating seasonal patterns.

## Variants

| Variant | Class | Best For |
|---|---|---|
| ARIMA | `statsmodels.tsa.arima.model.ARIMA` | Non-seasonal univariate time series |
| SARIMAX | `statsmodels.tsa.statespace.sarimax.SARIMAX` | Seasonal time series with optional exogenous regressors |
| auto_arima | `pmdarima.auto_arima` | Automatic order selection (if pmdarima installed) |

## When to Use
- Univariate time series with clear trend and/or seasonality.
- Dataset has a datetime index or orderable time column.
- Need interpretable forecasting model with confidence intervals.
- Historical data is stationary or can be made stationary via differencing.
- Short to medium forecast horizons.
- Classical statistical approach preferred over ML methods.

## When NOT to Use
- Multivariate time series with complex feature interactions — use ML regressors instead.
- Non-temporal tabular data — ARIMA is exclusively for time-ordered data.
- Very long forecast horizons (> 2x seasonal period) — accuracy degrades.
- Data with no temporal ordering or irregularly spaced timestamps.
- Dataset too short (< 30 observations) — insufficient data for seasonal estimation.
- Data with abrupt regime changes or structural breaks.

## Prerequisites
- **Datetime index**: Data must have a datetime column set as index or convertible to one.
- **Stationarity**: ARIMA requires stationary data (constant mean/variance). Use differencing (d parameter) or log-transform.
- **No missing timestamps**: Gaps in time series must be filled (forward fill / interpolation).
- **Scaling**: Not required — ARIMA operates on raw values.
- **Single target column**: ARIMA is univariate. Select one column to forecast.

## Hyperparameters (ARIMA order)

| Parameter | Notation | Range | Guide |
|---|---|---|---|
| `p` (AR order) | AR(p) | 0–5 | Number of autoregressive lags. Use PACF plot to determine. |
| `d` (differencing) | I(d) | 0–2 | Number of differences for stationarity. Use ADF test. d=1 usually sufficient. |
| `q` (MA order) | MA(q) | 0–5 | Number of moving average lags. Use ACF plot to determine. |
| `P` (seasonal AR) | SAR(P) | 0–2 | Seasonal autoregressive order. |
| `D` (seasonal diff) | SI(D) | 0–1 | Seasonal differencing. Usually 0 or 1. |
| `Q` (seasonal MA) | SMA(Q) | 0–2 | Seasonal moving average order. |
| `s` (seasonal period) | — | 4, 7, 12, 52 | Seasonal period. 12=monthly, 7=daily-weekly, 4=quarterly. |

## Code Template

### Basic ARIMA Forecasting

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from statsmodels.tsa.arima.model import ARIMA
from sklearn.metrics import mean_squared_error, mean_absolute_error
import json

# Prepare time series
ts = df[target_col].copy()

# Train/test split (last 20% for testing)
split_idx = int(len(ts) * 0.8)
train = ts[:split_idx]
test = ts[split_idx:]

# Fit ARIMA(1,1,1) — adjust order based on ACF/PACF analysis
model = ARIMA(train, order=(1, 1, 1))
fitted = model.fit()

print(fitted.summary().tables[1])

# Forecast
forecast = fitted.forecast(steps=len(test))

rmse = np.sqrt(mean_squared_error(test, forecast))
mae = mean_absolute_error(test, forecast)
mape = np.mean(np.abs((test.values - forecast.values) / test.values)) * 100

print(f"\nRMSE: {rmse:.4f}")
print(f"MAE: {mae:.4f}")
print(f"MAPE: {mape:.2f}%")
print(f"AIC: {fitted.aic:.2f}")
print(f"BIC: {fitted.bic:.2f}")

results = {
    "algorithm": "ARIMA(1,1,1)",
    "rmse": round(rmse, 4),
    "mae": round(mae, 4),
    "mape": round(mape, 2),
    "aic": round(fitted.aic, 2),
    "bic": round(fitted.bic, 2),
    "n_train": len(train),
    "n_test": len(test)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### SARIMAX with Seasonal Components

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from statsmodels.tsa.statespace.sarimax import SARIMAX
from sklearn.metrics import mean_squared_error, mean_absolute_error
import json

ts = df[target_col].copy()

split_idx = int(len(ts) * 0.8)
train = ts[:split_idx]
test = ts[split_idx:]

# SARIMAX(p,d,q)(P,D,Q,s) — example: monthly data with s=12
model = SARIMAX(
    train,
    order=(1, 1, 1),
    seasonal_order=(1, 1, 1, 12),
    enforce_stationarity=False,
    enforce_invertibility=False
)
fitted = model.fit(disp=False)

forecast = fitted.forecast(steps=len(test))

rmse = np.sqrt(mean_squared_error(test, forecast))
mae = mean_absolute_error(test, forecast)

print(f"RMSE: {rmse:.4f}")
print(f"MAE: {mae:.4f}")
print(f"AIC: {fitted.aic:.2f}")

results = {
    "algorithm": "SARIMAX(1,1,1)(1,1,1,12)",
    "rmse": round(rmse, 4),
    "mae": round(mae, 4),
    "aic": round(fitted.aic, 2)
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

### Stationarity Test & Order Selection

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from statsmodels.tsa.stattools import adfuller
import json

ts = df[target_col].copy()

# ADF test for stationarity
adf_result = adfuller(ts.dropna())
print("Augmented Dickey-Fuller Test:")
print(f"  ADF Statistic: {adf_result[0]:.4f}")
print(f"  p-value: {adf_result[1]:.6f}")
print(f"  Stationary: {'Yes' if adf_result[1] < 0.05 else 'No (needs differencing)'}")

# Check if differencing needed
if adf_result[1] >= 0.05:
    ts_diff = ts.diff().dropna()
    adf_diff = adfuller(ts_diff)
    print(f"\nAfter 1st differencing:")
    print(f"  ADF Statistic: {adf_diff[0]:.4f}")
    print(f"  p-value: {adf_diff[1]:.6f}")
    print(f"  Stationary: {'Yes' if adf_diff[1] < 0.05 else 'No'}")
    recommended_d = 1 if adf_diff[1] < 0.05 else 2
else:
    recommended_d = 0

print(f"\nRecommended d: {recommended_d}")

results = {
    "analysis": "Stationarity Test",
    "adf_statistic": round(adf_result[0], 4),
    "p_value": round(adf_result[1], 6),
    "is_stationary": adf_result[1] < 0.05,
    "recommended_d": recommended_d
}
print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **RMSE**: Root Mean Squared Error — primary metric for forecast accuracy.
- **MAE**: Mean Absolute Error — more robust to outliers than RMSE.
- **MAPE**: Mean Absolute Percentage Error — scale-independent, intuitive (< 10% = excellent).
- **AIC / BIC**: Model selection criteria. Lower = better. BIC penalizes complexity more.
- **Residual diagnostics**: Check for autocorrelation in residuals (Ljung-Box test).

## Common Pitfalls
1. **Non-stationary data without differencing** — ARIMA requires stationarity. ALWAYS test with ADF first.
2. **Wrong seasonal period** — s=12 for monthly, s=7 for daily-weekly, s=4 for quarterly. Wrong s = garbage results.
3. **Over-differencing** — d > 2 rarely needed and can amplify noise.
4. **Too high order (p, q > 5)** — overfitting. Start simple (1,1,1) and iterate.
5. **Too short series** — need at least 2*s observations for seasonal models. 50+ preferred.
6. **Ignoring forecast confidence intervals** — always report prediction intervals for uncertainty.
7. **Using ARIMA for non-temporal data** — ARIMA is ONLY for time-ordered sequential data.

## Dataset Size Guidelines

| Dataset Size | Observations | Recommendation |
|---|---|---|
| Very Short | < 30 | Insufficient for ARIMA. Use simple moving average. |
| Short | 30–100 | Basic ARIMA(p,d,q) without seasonal. Keep orders low. |
| Medium | 100–1.000 | Ideal. SARIMAX with seasonal components works well. |
| Large | > 1.000 | Excellent. Consider auto_arima for order selection. |
