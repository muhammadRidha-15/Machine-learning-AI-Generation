"""
ExecutionEngine - Deep execution module for Python sidecar.
Encapsulates AST safety validation, Jupyter-backed stateful session execution,
and stateless sandbox execution (run_in_sandbox).
"""

from typing import Any, Dict, Optional, Tuple
from core.session_manager import session_manager, SessionManager
from utils.executor import run_in_sandbox
from utils.validator import validate_script
from .diagnostics_context import emit
from core.profiling import build_runtime_summary, profile_from_csv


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

    def execute_session_step(
        self,
        session_id: str,
        code: str,
        target_column: Optional[str] = None,
        step_type: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Validate script safety and execute step statefully in persistent Python kernel.

        Returns:
            Dict containing success, stdout, stderr, execution_time_ms, new_profile, runtime_summary
        """
        result = self.session_manager.execute_step(session_id, code, target_column, step_type)
        return self._normalize_session_result(result)

    def interrupt_session(self, session_id: str) -> Dict[str, Any]:
        result = self.session_manager.interrupt_session(session_id)
        normalized = self._normalize_session_result(result)
        normalized["cancelled"] = bool(
            result.get("cancelled", normalized.get("error_code") == "EXECUTION_CANCELLED")
        )
        return normalized

    def reset_session(self, session_id: str) -> Dict[str, Any]:
        """Reset persistent session kernel state back to initial dataset."""
        profile = self.session_manager.reset_session(session_id)
        return {
            "success": True,
            "message": "Kernel session reset to initial state",
            "profile": profile,
        }

    def get_session_health(self, session_id: str) -> Optional[Dict[str, str]]:
        """Return caller-safe state without exposing adapter or process details."""
        try:
            health = self.session_manager.get_session_health(session_id)
        except ValueError:
            return None
        return {"status": str(health.get("status", "unknown"))}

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
            Dict containing success, stdout, stderr, output_csv_path, new_profile, runtime_summary, execution_time_ms
        """
        validation = validate_script(script)
        if not validation.is_safe:
            emit("step_execution", "ast_validation", "failed", error_code="ast_rejected", cause_category="validation")
            return {
                "success": False,
                "stdout": "",
                "stderr": f"Unsafe script: {validation.reason}",
                "output_csv_path": None,
                "new_profile": None,
                "runtime_summary": None,
                "execution_time_ms": 0,
            }

        result = run_in_sandbox(script=script, csv_path=csv_path, timeout=timeout)

        new_profile = None
        runtime_summary = None
        if result.success and result.output_csv_path:
            try:
                new_profile = profile_from_csv(result.output_csv_path)
                if new_profile:
                    runtime_summary = build_runtime_summary(new_profile)
            except Exception:
                new_profile = None
                runtime_summary = None

        return {
            "success": result.success,
            "stdout": result.stdout,
            "stderr": result.stderr,
            "output_csv_path": result.output_csv_path,
            "new_profile": new_profile,
            "runtime_summary": runtime_summary,
            "execution_time_ms": result.duration_ms,
        }

    def get_session_metadata(self, session_id: str) -> Optional[dict]:
        """Get current DataFrame metadata from active session."""
        try:
            return self.session_manager.get_df_state(session_id)
        except ValueError:
            return None

    def get_session_preview(self, session_id: str, limit: int = 10, offset: int = 0) -> Optional[dict]:
        """Get DataFrame preview from active session."""
        try:
            return self.session_manager.get_df_preview(session_id, limit=limit, offset=offset)
        except ValueError:
            return None

    def export_session_dataset(self, session_id: str, dest_path: str) -> str:
        """Export current session DataFrame to destination CSV file."""
        return self.session_manager.export_csv(session_id, dest_path)

    def end_session(self, session_id: str) -> bool:
        """Terminate active session and cleanup kernel resources."""
        self.session_manager.end_session(session_id)
        return True

    @staticmethod
    def _normalize_session_result(result: Dict[str, Any]) -> Dict[str, Any]:
        """Keep the public stateful contract stable across Jupyter lifecycle outcomes."""
        error_code = result.get("error_code")
        kernel_action = result.get("kernel_action")
        recovery_action = None
        if error_code == "EXECUTION_CANCELLED":
            recovery_action = None
        elif kernel_action in {"interrupted", "restarted"}:
            recovery_action = "retry"
        elif error_code == "KERNEL_UNAVAILABLE":
            recovery_action = "reset_session"

        plots = result.get("plots")
        if not isinstance(plots, list):
            plots = []

        normalized = {
            "success": bool(result.get("success", False)),
            "stdout": str(result.get("stdout", "")),
            "stderr": str(result.get("stderr", "")),
            "execution_time_ms": int(result.get("execution_time_ms", 0)),
            "plots": plots,
            "new_profile": result.get("new_profile"),
            "runtime_summary": result.get("runtime_summary"),
            "execution_output": result.get("execution_output"),
            "rollback": result.get("rollback"),
            "error_code": error_code if isinstance(error_code, str) else None,
            "recovery_action": recovery_action,
        }
        # Intentional cancellation is the only outcome allowed to expose kernel_action.
        if error_code == "EXECUTION_CANCELLED":
            normalized["kernel_action"] = kernel_action if isinstance(kernel_action, str) else None
        return normalized


# Global singleton instance for application FastAPI routers
execution_engine = ExecutionEngine()
