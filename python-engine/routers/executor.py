from fastapi import APIRouter
from pydantic import BaseModel
from utils.validator import validate_script
from utils.executor import run_in_sandbox
import pandas as pd

router = APIRouter()


class ExecuteRequest(BaseModel):
    script: str
    csv_path: str
    step_type: str


def quick_profile(csv_path: str) -> dict | None:
    try:
        df = pd.read_csv(csv_path)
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
            "problem_type": None,
            "target_candidates": [],
        }
    except Exception:
        return None


@router.post("/step")
async def execute_step(request: ExecuteRequest):
    validation = validate_script(request.script)
    if not validation.is_safe:
        return {
            "success": False,
            "stdout": "",
            "stderr": f"Unsafe script: {validation.reason}",
            "output_csv_path": None,
            "new_profile": None,
            "execution_time_ms": 0,
        }

    result = run_in_sandbox(
        script=request.script,
        csv_path=request.csv_path,
        timeout=30,
    )

    new_profile = None
    if result.success and result.output_csv_path:
        new_profile = quick_profile(result.output_csv_path)

    return {
        "success": result.success,
        "stdout": result.stdout,
        "stderr": result.stderr,
        "output_csv_path": result.output_csv_path,
        "new_profile": new_profile,
        "execution_time_ms": result.duration_ms,
    }
