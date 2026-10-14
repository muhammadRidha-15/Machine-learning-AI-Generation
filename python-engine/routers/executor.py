from fastapi import APIRouter
from core.engine import execution_engine
from models.executor_schemas import ExecuteRequest

router = APIRouter()


@router.post("/step")
async def execute_step(request: ExecuteRequest):
    return execution_engine.execute_sandbox_step(
        script=request.script,
        csv_path=request.csv_path,
        timeout=30,
    )
