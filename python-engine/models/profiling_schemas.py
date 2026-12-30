from pydantic import BaseModel
from typing import Optional


class ProfileRequest(BaseModel):
    csv_path: str


class DatasetProjectionRequest(ProfileRequest):
    fingerprint: str
    selected: list[int]


class ColumnAdvisorRequest(BaseModel):
    csv_path: str
    target_column: Optional[str] = None


class FilePreviewRequest(BaseModel):
    csv_path: str
    limit: int = 500
    offset: int = 0
