from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.kernel import read_csv_robust
from core.profiling import build_profile

router = APIRouter()


class ProfileRequest(BaseModel):
    csv_path: str


@router.post("/dataset")
async def profile_dataset(request: ProfileRequest):
    try:
        df = read_csv_robust(request.csv_path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"File not found: {request.csv_path}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read CSV: {str(e)}")

    return build_profile(df)
