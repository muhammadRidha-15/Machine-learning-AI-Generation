---
id: algorithm.timeseries.prophet
version: 1
owner: system
self_learning: true
---

# Prophet (Meta) Time Series

## Overview
Prophet is an additive decomposition model developed by Meta (Facebook) for time series forecasting. It decomposes a time series into trend, seasonality (daily/weekly/yearly), and holiday effects. Designed for business forecasting with strong seasonal effects and robust handling of missing data and outliers.

## When to Use
- Business time series with strong daily, weekly, or yearly seasonality.
- Data with known holiday effects or special events.
- Time series with missing data points or outliers — Prophet handles these gracefully.
- Non-technical users who need quick, reasonable forecasts without manual parameter tuning.
- Multiple seasonality patterns present simultaneously.
- Medium to long forecast horizons.

## When NOT to Use
- Sub-second or very high-frequency data (tick data) — Prophet designed for daily or coarser granularity.
- Non-temporal tabular data — Prophet is exclusively for time series.
- Very short series (< 2 seasonal cycles) — insufficient data for seasonality estimation.
- Need highly customized statistical models — ARIMA/SARIMAX offers more control.
- Prophet library not installed — it's an optional dependency, not part of sklearn.

## Prerequisites
- **Prophet installed**: `pip install prophet`. Not part of sklearn — must be available in the Python environment.
- **DataFrame format**: Prophet requires a DataFrame with exactly two columns: `ds` (datetime) and `y` (numeric target).
- **Datetime column**: Must be parseable as datetime. Rename to `ds`.
- **Target column**: Must be numeric. Rename to `y`.
- **No scaling needed**: Prophet operates on raw values.
- **Missing data OK**: Prophet handles gaps in time series natively.

## Hyperparameters

| Parameter | Default | Range | Guide |
|---|---|---|---|
| `seasonality_mode` | `'additive'` | `'additive'`, `'multiplicative'` | `'multiplicative'` when seasonal amplitude scales with trend level. |
| `changepoint_prior_scale` | `0.05` | `0.001`–`0.5` | Flexibility of trend. Higher = more flexible (risk overfitting). Lower = smoother trend. |
| `seasonality_prior_scale` | `10.0` | `0.01`–`50` | Strength of seasonality. Lower = dampen seasonal effects. |
| `holidays_prior_scale` | `10.0` | `0.01`–`50` | Strength of holiday effects. |
| `yearly_seasonality` | `'auto'` | `True`, `False`, `'auto'`, int | Enable yearly seasonality. `'auto'` detects from data length. |
| `weekly_seasonality` | `'auto'` | `True`, `False`, `'auto'`, int | Enable weekly pattern. |
| `daily_seasonality` | `'auto'` | `True`, `False`, `'auto'`, int | Enable daily pattern. Needs sub-daily data. |
| `interval_width` | `0.8` | `0.5`–`0.99` | Width of prediction intervals. |

## Code Template

### Basic Prophet Forecasting

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.metrics import mean_squared_error, mean_absolute_error
import json

try:
    from prophet import Prophet
    prophet_available = True
except ImportError:
    prophet_available = False

if not prophet_available:
    print("ERROR: Prophet library not installed. Install with: pip install prophet")
    results = {"error": "Prophet not installed"}
    print("\n=== RESULTS_JSON ===")
    print(json.dumps(results))
else:
    # Prepare Prophet format: ds (datetime) + y (target)
    date_cols = df.select_dtypes(include=['datetime64']).columns.tolist()
    if len(date_cols) == 0:
        # Try to find a date-like column
        for col in df.columns:
            if col != target_col:
                try:
                    pd.to_datetime(df[col])
                    date_cols = [col]
                    break
                except (ValueError, TypeError):
                    continue

    if len(date_cols) == 0:
        print("ERROR: No datetime column found for Prophet.")
        results = {"error": "No datetime column found"}
    else:
        prophet_df = pd.DataFrame({
            'ds': pd.to_datetime(df[date_cols[0]]),
            'y': df[target_col].values
        }).dropna()

        # Train/test split (last 20%)
        split_idx = int(len(prophet_df) * 0.8)
        train_df = prophet_df[:split_idx]
        test_df = prophet_df[split_idx:]

        model = Prophet(
            seasonality_mode='additive',
            changepoint_prior_scale=0.05,
            yearly_seasonality='auto',
            weekly_seasonality='auto',
            daily_seasonality=False
        )
        model.fit(train_df)

        # Create future dataframe for test period
        future = model.make_future_dataframe(periods=len(test_df), freq='D')
        forecast = model.predict(future)

        # Extract test predictions
        test_forecast = forecast.tail(len(test_df))
        y_pred = test_forecast['yhat'].values
        y_test = test_df['y'].values

        rmse = np.sqrt(mean_squared_error(y_test, y_pred))
        mae = mean_absolute_error(y_test, y_pred)
        mape = np.mean(np.abs((y_test - y_pred) / y_test)) * 100

        print(f"RMSE: {rmse:.4f}")
        print(f"MAE: {mae:.4f}")
        print(f"MAPE: {mape:.2f}%")
        print(f"Training samples: {len(train_df)}")
        print(f"Test samples: {len(test_df)}")

        # Trend and seasonality components
        print("\nComponents detected:")
        print(f"  Trend range: {forecast['trend'].min():.2f} to {forecast['trend'].max():.2f}")
        if 'yearly' in forecast.columns:
            print(f"  Yearly seasonality range: {forecast['yearly'].min():.2f} to {forecast['yearly'].max():.2f}")
        if 'weekly' in forecast.columns:
            print(f"  Weekly seasonality range: {forecast['weekly'].min():.2f} to {forecast['weekly'].max():.2f}")

        results = {
            "algorithm": "Prophet",
            "rmse": round(rmse, 4),
            "mae": round(mae, 4),
            "mape": round(mape, 2),
            "n_train": len(train_df),
            "n_test": len(test_df)
        }

    print("\n=== RESULTS_JSON ===")
    print(json.dumps(results, default=str))
```

### Prophet with Hyperparameter Tuning

```python
import warnings
warnings.filterwarnings('ignore')
import pandas as pd
import numpy as np
from sklearn.metrics import mean_squared_error
import json

try:
    from prophet import Prophet
    prophet_available = True
except ImportError:
    prophet_available = False

if not prophet_available:
    print("ERROR: Prophet library not installed.")
    results = {"error": "Prophet not installed"}
else:
    date_cols = df.select_dtypes(include=['datetime64']).columns.tolist()
    if len(date_cols) == 0:
        for col in df.columns:
            if col != target_col:
                try:
                    pd.to_datetime(df[col])
                    date_cols = [col]
                    break
                except (ValueError, TypeError):
                    continue

    prophet_df = pd.DataFrame({
        'ds': pd.to_datetime(df[date_cols[0]]),
        'y': df[target_col].values
    }).dropna()

    split_idx = int(len(prophet_df) * 0.8)
    train_df = prophet_df[:split_idx]
    test_df = prophet_df[split_idx:]

    best_rmse = float('inf')
    best_params = {}

    param_grid = [
        {'changepoint_prior_scale': 0.01, 'seasonality_mode': 'additive'},
        {'changepoint_prior_scale': 0.05, 'seasonality_mode': 'additive'},
        {'changepoint_prior_scale': 0.1, 'seasonality_mode': 'additive'},
        {'changepoint_prior_scale': 0.05, 'seasonality_mode': 'multiplicative'},
        {'changepoint_prior_scale': 0.1, 'seasonality_mode': 'multiplicative'},
    ]

    print(f"{'CPS':>6} | {'Mode':>15} | {'RMSE':>10}")
    print("-" * 38)

    for params in param_grid:
        m = Prophet(
            changepoint_prior_scale=params['changepoint_prior_scale'],
            seasonality_mode=params['seasonality_mode'],
            daily_seasonality=False
        )
        m.fit(train_df)
        future = m.make_future_dataframe(periods=len(test_df), freq='D')
        fc = m.predict(future)
        y_pred = fc.tail(len(test_df))['yhat'].values
        rmse = np.sqrt(mean_squared_error(test_df['y'].values, y_pred))

        print(f"{params['changepoint_prior_scale']:>6} | {params['seasonality_mode']:>15} | {rmse:>10.4f}")

        if rmse < best_rmse:
            best_rmse = rmse
            best_params = params

    print(f"\nBest params: {best_params}")
    print(f"Best RMSE: {best_rmse:.4f}")

    results = {
        "algorithm": "Prophet (Tuned)",
        "best_params": best_params,
        "best_rmse": round(best_rmse, 4)
    }

print("\n=== RESULTS_JSON ===")
print(json.dumps(results, default=str))
```

## Evaluation Metrics
- **RMSE**: Primary forecast accuracy metric.
- **MAE**: More robust to outliers.
- **MAPE**: Scale-independent. < 10% = excellent, 10–20% = good, > 20% = review needed.
- **Component plots**: Trend, seasonality, and holiday decomposition for interpretability.
- **Prediction intervals**: Use `yhat_lower` and `yhat_upper` for uncertainty quantification.

## Common Pitfalls
1. **Prophet not installed** — it's not part of sklearn or statsmodels. Must be explicitly installed. Always wrap in try/except.
2. **Wrong column names** — Prophet strictly requires `ds` and `y` columns. Rename before fitting.
3. **Wrong frequency** — `make_future_dataframe(freq=...)` must match data frequency. `'D'` for daily, `'M'` for monthly, `'H'` for hourly.
4. **Multiplicative seasonality on data with zeros** — will cause division issues. Use additive if target contains zeros.
5. **Overfitting with high changepoint_prior_scale** — > 0.5 makes trend too flexible. Start with 0.05.
6. **Missing daily_seasonality=False** — Prophet enables daily seasonality by default for sub-daily data, which adds many parameters.
7. **Very short series** — need at least 2 full seasonal cycles for reliable seasonality estimation.

## Dataset Size Guidelines

| Dataset Size | Observations | Recommendation |
|---|---|---|
| Very Short | < 60 | Marginal. Disable seasonality or use ARIMA. |
| Short | 60–365 | OK for weekly seasonality. Yearly may be unreliable. |
| Medium | 365–2.000 | Ideal. All seasonality components work well. |
| Large | > 2.000 | Excellent. Multiple seasonal patterns detected reliably. |
