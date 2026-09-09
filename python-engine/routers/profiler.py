from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.kernel import read_csv_robust
from core.profiling import build_profile

router = APIRouter()


class ProfileRequest(BaseModel):
    csv_path: str


class FilePreviewRequest(BaseModel):
    csv_path: str
    limit: int = 500
    offset: int = 0


@router.post("/dataset")
async def profile_dataset(request: ProfileRequest):
    try:
        df = read_csv_robust(request.csv_path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"File not found: {request.csv_path}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read CSV: {str(e)}")

    return build_profile(df)


@router.post("/preview")
async def preview_file(request: FilePreviewRequest):
    try:
        df = read_csv_robust(request.csv_path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"File not found: {request.csv_path}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read CSV: {str(e)}")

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
