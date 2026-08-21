from fastapi import APIRouter
from pydantic import BaseModel
from core.engine import execution_engine

router = APIRouter()


class ExecuteRequest(BaseModel):
    script: str
    csv_path: str
    step_type: str


@router.post("/step")
async def execute_step(request: ExecuteRequest):
    return execution_engine.execute_sandbox_step(
        script=request.script,
        csv_path=request.csv_path,
        timeout=30,
    )
