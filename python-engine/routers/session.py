"""
Session API Router - FastAPI endpoints for session management.
Delegates session management and execution to ExecutionEngine domain facade.
"""

import asyncio

from fastapi import APIRouter, HTTPException
import tempfile
import os

from core.engine import execution_engine
from models.session_schemas import (
    CreateSessionRequest,
    ExecuteStepRequest,
    ExecuteStepResponse,
    ReplaySessionRequest,
    SessionHealthResponse,
    SessionMutationResponse,
)

router = APIRouter()


@router.post("/create")
async def create_session(request: CreateSessionRequest):
    """Create new Python session with CSV loaded."""
    try:
        session_id, profile = await asyncio.to_thread(
            execution_engine.create_session, request.csv_path, request.target_column
        )
        return {
            "session_id": session_id,
            "profile": profile,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/execute", response_model=ExecuteStepResponse, response_model_exclude_none=True)
async def execute_step(session_id: str, request: ExecuteStepRequest):
    """Execute code statefully in session kernel."""
    try:
        result = await asyncio.to_thread(
            execution_engine.execute_session_step,
            session_id,
            request.code,
            request.target_column,
            request.step_type,
        )
        return result
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/interrupt")
async def interrupt_session(session_id: str):
    """Interrupt the active execution in this session kernel."""
    try:
        return await asyncio.to_thread(execution_engine.interrupt_session, session_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/reset", response_model=SessionMutationResponse)
async def reset_session(session_id: str):
    """Reset persistent session kernel state back to initial dataset load."""
    try:
        result = await asyncio.to_thread(execution_engine.reset_session, session_id)
        return result
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{session_id}/replay-manifest")
async def get_replay_manifest(session_id: str):
    """Return only serializable replay inputs; never kernel connection state."""
    try:
        return await asyncio.to_thread(execution_engine.get_session_replay_manifest, session_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{session_id}/replay")
async def replay_manifest(session_id: str, request: ReplaySessionRequest):
    """Replay a pre-validated archive manifest in this session's fresh kernel."""
    try:
        return await asyncio.to_thread(
            execution_engine.replay_session_manifest, session_id, request.manifest
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=409, detail=str(e))


@router.get("/{session_id}/health", response_model=SessionHealthResponse)
async def get_session_health(session_id: str):
    """Return caller-safe health for the stateful execution session."""
    health = await asyncio.to_thread(execution_engine.get_session_health, session_id)
    if health is None:
        raise HTTPException(status_code=404, detail=f"Session {session_id} not found")
    return health


@router.get("/{session_id}/state")
async def get_df_state(session_id: str):
    """Get current DataFrame metadata."""
    try:
        metadata = await asyncio.to_thread(execution_engine.get_session_metadata, session_id)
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
async def get_df_preview(session_id: str, limit: int = 10, offset: int = 0):
    """Get realtime DataFrame preview for session after execution steps."""
    try:
        preview = await asyncio.to_thread(
            execution_engine.get_session_preview, session_id, limit, offset
        )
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

        result_path = await asyncio.to_thread(execution_engine.export_session_dataset, session_id, temp_path)

        return {
            "csv_path": result_path,
        }
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/{session_id}", response_model=SessionMutationResponse)
async def end_session(session_id: str):
    """End session and cleanup resources."""
    try:
        await asyncio.to_thread(execution_engine.end_session, session_id)
        return {"success": True, "message": "Session ended successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
