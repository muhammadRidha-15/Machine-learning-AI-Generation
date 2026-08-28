"""
SessionManager - Manages multiple Python kernel sessions.
Handles creation, execution, cleanup, and idle timeout.
"""

from typing import Dict, Optional, Tuple
from datetime import datetime, timedelta
import uuid
import threading
from .kernel import PythonKernel


class SessionManager:
    """
    Manages multiple Python kernel sessions.
    
    Features:
    - Multi-session support (currently limited to 1 active session)
    - Auto-cleanup on idle timeout (30 minutes default)
    - Thread-safe operations
    - Background cleanup thread
    """
    
    def __init__(self, idle_timeout_minutes: int = 30):
        """
        Initialize SessionManager.
        
        Args:
            idle_timeout_minutes: Auto-cleanup timeout in minutes
        """
        self.sessions: Dict[str, PythonKernel] = {}
        self.idle_timeout = timedelta(minutes=idle_timeout_minutes)
        self._lock = threading.Lock()
        
        # Start background cleanup thread
        self._start_cleanup_thread()
    
    def create_session(self, csv_path: str, target_column: Optional[str] = None) -> Tuple[str, Optional[dict]]:
        """
        Create new Python session and load CSV.

        Args:
            csv_path: Path to initial CSV file
            target_column: Target column name for safety net protection

        Returns:
            Tuple of (session_id, initial_profile)
        """
        session_id = str(uuid.uuid4())

        with self._lock:
            # For now: single session limit (destroy old if exists)
            # Future: support multiple concurrent sessions
            if self.sessions:
                old_session_id = list(self.sessions.keys())[0]
                self.end_session(old_session_id)

            kernel = PythonKernel(session_id, csv_path)
            if target_column:
                kernel.target_column = target_column
            self.sessions[session_id] = kernel

        profile = kernel.get_metadata()

        return session_id, profile
    
    def execute_step(self, session_id: str, code: str, target_column: Optional[str] = None) -> dict:
        """
        Execute code in session kernel.

        Args:
            session_id: Session identifier
            code: Python code to execute
            target_column: Optional target column name for safety net update

        Returns:
            {
                'success': bool,
                'stdout': str,
                'stderr': str,
                'execution_time_ms': int,
                'new_profile': dict | None
            }

        Raises:
            ValueError: If session not found
        """
        with self._lock:
            kernel = self.sessions.get(session_id)
            if not kernel:
                raise ValueError(f"Session {session_id} not found")

        # Update target column if provided
        if target_column and not kernel.target_column:
            kernel.target_column = target_column

        # Execute code
        result = kernel.execute(code)
        
        # Extract new profile if successful
        if result['success']:
            result['new_profile'] = kernel.get_metadata()
        else:
            result['new_profile'] = None
        
        return result

    def reset_session(self, session_id: str) -> dict:
        """
        Reset kernel DataFrame state back to initial CSV load.

        Args:
            session_id: Session identifier

        Returns:
            Reset dataset metadata profile

        Raises:
            ValueError: If session not found
        """
        with self._lock:
            kernel = self.sessions.get(session_id)
            if not kernel:
                raise ValueError(f"Session {session_id} not found")

        kernel.reset()
        return kernel.get_metadata() or {}

    def export_csv(self, session_id: str, output_path: str) -> str:
        """
        Export session DataFrame to CSV (on-demand).
        
        Args:
            session_id: Session identifier
            output_path: Destination path
            
        Returns:
            output_path (confirmed)
            
        Raises:
            ValueError: If session not found
        """
        with self._lock:
            kernel = self.sessions.get(session_id)
            if not kernel:
                raise ValueError(f"Session {session_id} not found")
        
        return kernel.export_csv(output_path)
    
    def get_df_state(self, session_id: str) -> Optional[dict]:
        """
        Get current DataFrame metadata.

        Args:
            session_id: Session identifier

        Returns:
            Dataset profile dict

        Raises:
            ValueError: If session not found
        """
        with self._lock:
            kernel = self.sessions.get(session_id)
            if not kernel:
                raise ValueError(f"Session {session_id} not found")

        return kernel.get_metadata()

    def get_df_preview(self, session_id: str, limit: int = 10, offset: int = 0, df_name: str = "df") -> Optional[dict]:
        """
        Get real-time DataFrame preview for active session.

        Args:
            session_id: Session identifier
            limit: Maximum rows to return (default 10)
            offset: Starting row index (default 0)
            df_name: Name of the DataFrame variable in kernel (default "df")

        Returns:
            Dict containing shape, columns, dtypes, data preview rows, etc.

        Raises:
            ValueError: If session not found
        """
        with self._lock:
            kernel = self.sessions.get(session_id)
            if not kernel:
                raise ValueError(f"Session {session_id} not found")

        return kernel.get_preview(limit=limit, offset=offset, df_name=df_name)
    
    def end_session(self, session_id: str) -> None:
        """
        Manually end session and cleanup resources.
        
        Args:
            session_id: Session identifier
        """
        with self._lock:
            kernel = self.sessions.pop(session_id, None)
            if kernel:
                kernel.cleanup()
    
    def cleanup_idle_sessions(self) -> None:
        """
        Remove sessions idle > timeout.
        Called periodically by background thread.
        """
        now = datetime.now()
        
        with self._lock:
            expired = [
                sid for sid, kernel in self.sessions.items()
                if now - kernel.last_activity > self.idle_timeout
            ]
            
            for sid in expired:
                kernel = self.sessions.pop(sid)
                kernel.cleanup()
                print(f"[SessionManager] Cleaned up idle session: {sid}")
    
    def _start_cleanup_thread(self) -> None:
        """Start background thread for auto-cleanup."""
        def cleanup_loop():
            import time
            while True:
                time.sleep(300)  # Check every 5 minutes
                self.cleanup_idle_sessions()
        
        thread = threading.Thread(target=cleanup_loop, daemon=True)
        thread.start()


# Global instance
session_manager = SessionManager(idle_timeout_minutes=30)
