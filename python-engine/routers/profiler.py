from fastapi import APIRouter, HTTPException
from starlette.concurrency import run_in_threadpool

from core.kernel import read_csv_robust
from core.profiling import build_profile, analyze_columns
from models.profiling_schemas import (
    ColumnAdvisorRequest,
    FilePreviewRequest,
    ProfileRequest,
)

router = APIRouter()


@router.post("/dataset")
async def profile_dataset(request: ProfileRequest):
    try:
        df = await run_in_threadpool(read_csv_robust, request.csv_path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"File not found: {request.csv_path}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read CSV: {str(e)}")

    return await run_in_threadpool(build_profile, df)


@router.post("/column-advisor")
async def column_advisor(request: ColumnAdvisorRequest):
    """
    Statistical analysis engine for Column Advisor.
    Returns detailed column statistics with recommendations for imputation, scaling, encoding.
    """
    try:
        df = await run_in_threadpool(read_csv_robust, request.csv_path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"File not found: {request.csv_path}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read CSV: {str(e)}")

    try:
        results = await run_in_threadpool(analyze_columns, df, request.target_column)
        return {"columns": results}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Analysis failed: {str(e)}")


@router.post("/preview")
async def preview_file(request: FilePreviewRequest):
    try:
        df = await run_in_threadpool(read_csv_robust, request.csv_path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"File not found: {request.csv_path}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read CSV: {str(e)}")

    def _extract_preview():
        total_rows = int(df.shape[0])
        total_cols = int(df.shape[1])
        sliced_df = df.iloc[request.offset : request.offset + request.limit]
        preview_rows = sliced_df.fillna("").astype(str).to_dict(orient="records")
        return {
            "shape": [total_rows, total_cols],
            "columns": [str(c) for c in df.columns],
            "dtypes": {str(k): str(v) for k, v in df.dtypes.to_dict().items()},
            "total_rows": total_rows,
            "total_columns": total_cols,
            "limit": request.limit,
            "offset": request.offset,
            "data": preview_rows,
        }

    return await run_in_threadpool(_extract_preview)
