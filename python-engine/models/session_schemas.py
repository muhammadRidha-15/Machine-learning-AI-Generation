from pydantic import BaseModel
from typing import Optional


class CreateSessionRequest(BaseModel):
    csv_path: str
    target_column: Optional[str] = None


class ExecuteStepRequest(BaseModel):
    code: str
    target_column: Optional[str] = None
