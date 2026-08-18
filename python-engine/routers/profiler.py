from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import pandas as pd
from core.kernel import read_csv_robust

router = APIRouter()


class ProfileRequest(BaseModel):
    csv_path: str


def suggest_target_columns(df: pd.DataFrame) -> list[str]:
    candidates = []
    target_keywords = ["target", "label", "class", "output", "y", "survived",
                       "price", "result", "outcome", "churn", "fraud"]
    cols_lower = {str(col).lower(): str(col) for col in df.columns}

    for keyword in target_keywords:
        for col_lower, col_orig in cols_lower.items():
            if keyword in col_lower and col_orig not in candidates:
                candidates.append(col_orig)

    if not candidates and len(df.columns) > 0:
        last_col = str(df.columns[-1])
        candidates.append(last_col)

    return candidates


def detect_problem_type(df: pd.DataFrame) -> str | None:
    target_candidates = suggest_target_columns(df)
    if not target_candidates:
        return None
    target_col = target_candidates[0]
    n_unique = len(df[target_col].unique())
    n_rows = len(df)
    if n_rows == 0:
        return None
    if n_unique <= 20 or (n_unique / n_rows) < 0.05:
        return "classification"
    return "regression"


@router.post("/dataset")
async def profile_dataset(request: ProfileRequest):
    try:
        df = read_csv_robust(request.csv_path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"File not found: {request.csv_path}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read CSV: {str(e)}")

    missing_dict = df.isnull().sum().to_dict()
    missing_values = {str(k): int(v) for k, v in missing_dict.items()}
    total = len(df)
    missing_ratio = {str(k): round(float(v) / total, 4) if total > 0 else 0.0 for k, v in missing_dict.items()}
    uniques = df.nunique().to_dict()
    unique_counts = {str(k): int(v) for k, v in uniques.items()}

    return {
        "shape": [int(df.shape[0]), int(df.shape[1])],
        "columns": [str(c) for c in df.columns],
        "dtypes": {str(k): str(v) for k, v in df.dtypes.to_dict().items()},
        "missing_values": missing_values,
        "missing_ratio": missing_ratio,
        "numeric_cols": [str(c) for c in df.select_dtypes(include="number").columns],
        "categorical_cols": [str(c) for c in df.select_dtypes(include="object").columns],
        "unique_counts": unique_counts,
        "sample": df.head(5).fillna("").astype(str).to_dict(orient="records"),
        "problem_type": detect_problem_type(df),
        "target_candidates": suggest_target_columns(df),
    }
