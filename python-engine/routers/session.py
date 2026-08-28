"""
Session API Router - FastAPI endpoints for session management.
Delegates session management and execution to ExecutionEngine domain facade.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional
from core.engine import execution_engine
import tempfile
import os

router = APIRouter()


class CreateSessionRequest(BaseModel):
    csv_path: str
    target_column: Optional[str] = None


class ExecuteStepRequest(BaseModel):
    code: str
    target_column: Optional[str] = None


@router.post("/create")
async def create_session(request: CreateSessionRequest):
    """Create new Python session with CSV loaded."""
    try:
        session_id, profile = execution_engine.create_session(request.csv_path, request.target_column)
        return {
            "session_id": session_id,
            "profile": profile,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/execute")
async def execute_step(session_id: str, request: ExecuteStepRequest):
    """Execute code statefully in session kernel."""
    try:
        result = execution_engine.execute_session_step(session_id, request.code, request.target_column)
        return result
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/reset")
async def reset_session(session_id: str):
    """Reset persistent session kernel state back to initial dataset load."""
    try:
        result = execution_engine.reset_session(session_id)
        return result
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{session_id}/state")
async def get_df_state(session_id: str):
    """Get current DataFrame metadata."""
    try:
        metadata = execution_engine.get_session_metadata(session_id)
        if metadata is None:
            raise HTTPException(status_code=404, detail=f"Session {session_id} not found")
        return metadata
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{session_id}/preview")
async def get_df_preview(session_id: str, limit: int = 10, offset: int = 0, df_name: str = "df"):
    """Get realtime DataFrame preview for session after execution steps."""
    try:
        preview = execution_engine.get_session_preview(session_id, limit=limit, offset=offset, df_name=df_name)
        if preview is None:
            raise HTTPException(status_code=404, detail=f"Session {session_id} not found")
        return preview
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/export")
async def export_csv(session_id: str):
    """Export current DataFrame to temporary CSV (on-demand)."""
    try:
        temp_dir = tempfile.gettempdir()
        temp_path = os.path.join(temp_dir, f"mlflow_export_{session_id[:8]}.csv")

        result_path = execution_engine.export_session_dataset(session_id, temp_path)

        return {
            "csv_path": result_path,
        }
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/{session_id}")
async def end_session(session_id: str):
    """End session and cleanup resources."""
    try:
        execution_engine.end_session(session_id)
        return {"message": "Session ended successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
