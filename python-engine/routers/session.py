"""
Session API Router - FastAPI endpoints for session management.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from core.session_manager import session_manager
import tempfile
import os

router = APIRouter()


class CreateSessionRequest(BaseModel):
    csv_path: str


class ExecuteStepRequest(BaseModel):
    code: str


@router.post("/create")
async def create_session(request: CreateSessionRequest):
    """
    Create new Python session with CSV loaded.
    
    Returns:
        {
            'session_id': str,
            'profile': dict
        }
    """
    try:
        session_id, profile = session_manager.create_session(request.csv_path)
        return {
            "session_id": session_id,
            "profile": profile,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/execute")
async def execute_step(session_id: str, request: ExecuteStepRequest):
    """
    Execute code in session kernel.
    
    Returns:
        {
            'success': bool,
            'stdout': str,
            'stderr': str,
            'execution_time_ms': int,
            'new_profile': dict | None
        }
    """
    try:
        result = session_manager.execute_step(session_id, request.code)
        return result
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{session_id}/state")
async def get_df_state(session_id: str):
    """
    Get current DataFrame metadata.
    
    Returns:
        Dataset profile dict
    """
    try:
        metadata = session_manager.get_df_state(session_id)
        return metadata
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/export")
async def export_csv(session_id: str):
    """
    Export current DataFrame to temporary CSV (on-demand).
    
    Returns:
        {
            'csv_path': str
        }
    """
    try:
        temp_dir = tempfile.gettempdir()
        temp_path = os.path.join(temp_dir, f"mlflow_export_{session_id[:8]}.csv")
        
        result_path = session_manager.export_csv(session_id, temp_path)
        
        return {
            "csv_path": result_path,
        }
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/{session_id}")
async def end_session(session_id: str):
    """
    End session and cleanup resources.
    
    Returns:
        {
            'message': str
        }
    """
    try:
        session_manager.end_session(session_id)
        return {"message": "Session ended successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
