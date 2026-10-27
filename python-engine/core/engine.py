"""
ExecutionEngine - Deep execution module for Python sidecar.
Encapsulates AST safety validation, stateful session execution (PythonKernel/SessionManager),
and stateless sandbox execution (run_in_sandbox).
"""

from typing import Dict, Any, Optional, Tuple
from core.session_manager import session_manager, SessionManager
from utils.executor import run_in_sandbox
from utils.validator import validate_script
from core.profiling import profile_from_csv


class ExecutionEngine:
    """
    Unified execution engine for Python ML operations.
    Acts as single facade behind FastAPI router endpoints.
    """

    def __init__(self, manager: Optional[SessionManager] = None):
        self.session_manager = manager or session_manager

    def create_session(self, csv_path: str, target_column: Optional[str] = None) -> Tuple[str, Optional[dict]]:
        """Create new stateful kernel session loaded with CSV dataset."""
        return self.session_manager.create_session(csv_path, target_column)

    def execute_session_step(self, session_id: str, code: str, target_column: Optional[str] = None) -> Dict[str, Any]:
        """
        Validate script safety and execute step statefully in persistent Python kernel.

        Returns:
            Dict containing success, stdout, stderr, execution_time_ms, new_profile
        """
        validation = validate_script(code)
        if not validation.is_safe:
            return {
                "success": False,
                "stdout": "",
                "stderr": f"Unsafe script: {validation.reason}",
                "execution_time_ms": 0,
                "new_profile": None,
            }

        return self.session_manager.execute_step(session_id, code, target_column)

    def reset_session(self, session_id: str) -> Dict[str, Any]:
        """Reset persistent session kernel state back to initial dataset."""
        profile = self.session_manager.reset_session(session_id)
        return {
            "success": True,
            "message": "Kernel session reset to initial state",
            "profile": profile,
        }

    def get_session_replay_manifest(self, session_id: str) -> Dict[str, Any]:
        """Return the deterministic replay history for a Jupyter session."""
        return self.session_manager.get_replay_manifest(session_id)

    def replay_session_manifest(self, session_id: str, manifest: Dict[str, Any]) -> Dict[str, Any]:
        """Replay a verified manifest in the session's fresh Jupyter kernel."""
        return self.session_manager.replay_session(session_id, manifest)

    def execute_sandbox_step(
        self, script: str, csv_path: str, timeout: int = 30
    ) -> Dict[str, Any]:
        """
        Validate script safety and execute step statelessly in subprocess sandbox.

        Returns:
            Dict containing success, stdout, stderr, output_csv_path, new_profile, execution_time_ms
        """
        validation = validate_script(script)
        if not validation.is_safe:
            return {
                "success": False,
                "stdout": "",
                "stderr": f"Unsafe script: {validation.reason}",
                "output_csv_path": None,
                "new_profile": None,
                "execution_time_ms": 0,
            }

        result = run_in_sandbox(script=script, csv_path=csv_path, timeout=timeout)

        new_profile = None
        if result.success and result.output_csv_path:
            try:
                new_profile = profile_from_csv(result.output_csv_path)
            except Exception:
                new_profile = None

        return {
            "success": result.success,
            "stdout": result.stdout,
            "stderr": result.stderr,
            "output_csv_path": result.output_csv_path,
            "new_profile": new_profile,
            "execution_time_ms": result.duration_ms,
        }

    def get_session_metadata(self, session_id: str) -> Optional[dict]:
        """Get current DataFrame metadata from active session."""
        try:
            return self.session_manager.get_df_state(session_id)
        except ValueError:
            return None

    def get_session_preview(self, session_id: str, limit: int = 10, offset: int = 0, df_name: str = "df") -> Optional[dict]:
        """Get DataFrame preview from active session."""
        try:
            return self.session_manager.get_df_preview(session_id, limit=limit, offset=offset, df_name=df_name)
        except ValueError:
            return None

    def export_session_dataset(self, session_id: str, dest_path: str) -> str:
        """Export current session DataFrame to destination CSV file."""
        return self.session_manager.export_csv(session_id, dest_path)

    def end_session(self, session_id: str) -> bool:
        """Terminate active session and cleanup kernel resources."""
        self.session_manager.end_session(session_id)
        return True


# Global singleton instance for application FastAPI routers
execution_engine = ExecutionEngine()
