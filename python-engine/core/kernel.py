"""
PythonKernel - Persistent Python execution kernel for single session.
Maintains DataFrame state across multiple step executions (Jupyter-like).
"""

import pandas as pd
import numpy as np
from datetime import datetime
from typing import Dict, Any, List, Optional
import warnings

warnings.filterwarnings('ignore')


def read_csv_robust(csv_path: str) -> pd.DataFrame:
    """
    Read CSV robustly supporting multiple encodings and auto-detecting semicolon delimiters.
    """
    encodings = ['utf-8', 'utf-8-sig', 'latin-1', 'cp1252']
    df = None
    last_err = None

    for enc in encodings:
        try:
            df = pd.read_csv(csv_path, encoding=enc)
            break
        except Exception as e:
            last_err = e

    if df is None:
        raise last_err or ValueError(f"Gagal membaca file CSV: {csv_path}")

    # Auto-detect semicolon separator if single column and ';' in columns
    if len(df.columns) == 1 and ';' in str(df.columns[0]):
        for enc in encodings:
            try:
                df = pd.read_csv(csv_path, encoding=enc, sep=';')
                break
            except Exception:
                pass

    return df


def suggest_target_columns(df: pd.DataFrame) -> list[str]:
    candidates = []
    target_keywords = ["target", "label", "class", "output", "y", "survived",
                       "price", "result", "outcome", "churn", "fraud"]
    cols_lower = {str(col).lower(): str(col) for col in df.columns}

    for keyword in target_keywords:
        for col_lower, col_orig in cols_lower.items():
            if keyword in col_lower and col_orig not in candidates:
                candidates.append(col_orig)

    if not candidates and len(df.columns) > 0:
        last_col = str(df.columns[-1])
        candidates.append(last_col)

    return candidates


def detect_problem_type(df: pd.DataFrame) -> str | None:
    target_candidates = suggest_target_columns(df)
    if not target_candidates:
        return None
    target_col = target_candidates[0]
    n_unique = len(df[target_col].unique())
    n_rows = len(df)
    if n_rows == 0:
        return None
    if n_unique <= 20 or (n_unique / n_rows) < 0.05:
        return "classification"
    return "regression"


class PythonKernel:
    """
    Persistent Python execution kernel for single session.
    Maintains DataFrame state across multiple step executions.

    Features:
    - In-memory DataFrame persistence (no CSV I/O between steps)
    - Transaction rollback on execution error
    - Metadata extraction without disk writes
    - Execution history tracking
    """

    def __init__(self, session_id: str, csv_path: str):
        """
        Initialize kernel and load initial CSV.

        Args:
            session_id: Unique session identifier
            csv_path: Path to initial CSV file
        """
        self.session_id = session_id
        self.csv_path = csv_path
        self.globals_dict: Dict[str, Any] = {
            'pd': pd,
            'np': np,
            'df': None,
        }
        self.code_history: List[str] = []
        self.last_activity = datetime.now()
        self._df_checkpoint: Optional[pd.DataFrame] = None

        # Load initial CSV into memory
        self.globals_dict['df'] = read_csv_robust(csv_path)
    
    def checkpoint_df(self) -> None:
        """Save current DataFrame state before execution (transaction begin)."""
        if self.globals_dict['df'] is not None:
            self._df_checkpoint = self.globals_dict['df'].copy()
    
    def rollback_df(self) -> None:
        """Restore DataFrame to checkpoint state on error (transaction rollback)."""
        if self._df_checkpoint is not None:
            self.globals_dict['df'] = self._df_checkpoint.copy()
    
    def execute(self, code: str) -> Dict[str, Any]:
        """
        Execute code in kernel namespace with transaction support.
        
        Args:
            code: Python code to execute
            
        Returns:
            {
                'success': bool,
                'stdout': str,
                'stderr': str,
                'execution_time_ms': int
            }
        """
        self.last_activity = datetime.now()
        self.checkpoint_df()
        
        import io
        import sys
        from time import time
        
        stdout_capture = io.StringIO()
        stderr_capture = io.StringIO()
        old_stdout = sys.stdout
        old_stderr = sys.stderr
        
        start = time()
        
        try:
            sys.stdout = stdout_capture
            sys.stderr = stderr_capture
            
            # Execute code in kernel namespace
            exec(code, self.globals_dict)
            
            duration_ms = int((time() - start) * 1000)
            
            # Record successful execution
            self.code_history.append(code)
            
            return {
                'success': True,
                'stdout': stdout_capture.getvalue(),
                'stderr': '',
                'execution_time_ms': duration_ms,
            }
        
        except Exception as e:
            duration_ms = int((time() - start) * 1000)
            
            # Rollback DataFrame on error
            self.rollback_df()
            
            return {
                'success': False,
                'stdout': stdout_capture.getvalue(),
                'stderr': str(e),
                'execution_time_ms': duration_ms,
            }
        
        finally:
            sys.stdout = old_stdout
            sys.stderr = old_stderr
    
    def get_metadata(self) -> Optional[Dict[str, Any]]:
        """
        Extract DataFrame metadata without saving CSV.
        
        Returns:
            Dataset profile dict with shape, dtypes, sample, etc.
            None if df is not available.
        """
        df = self.globals_dict.get('df')
        
        if df is None or not isinstance(df, pd.DataFrame):
            return None
        
        # Calculate missing values
        missing_dict = df.isnull().sum().to_dict()
        missing_values = {str(k): int(v) for k, v in missing_dict.items()}
        
        total = len(df)
        missing_ratio = {
            str(k): round(float(v) / total, 4) if total > 0 else 0.0
            for k, v in missing_dict.items()
        }
        
        # Calculate unique counts
        uniques = df.nunique().to_dict()
        unique_counts = {str(k): int(v) for k, v in uniques.items()}
        
        return {
            'shape': [int(df.shape[0]), int(df.shape[1])],
            'columns': [str(c) for c in df.columns],
            'dtypes': {str(k): str(v) for k, v in df.dtypes.to_dict().items()},
            'missing_values': missing_values,
            'missing_ratio': missing_ratio,
            'numeric_cols': [str(c) for c in df.select_dtypes(include='number').columns],
            'categorical_cols': [str(c) for c in df.select_dtypes(include='object').columns],
            'unique_counts': unique_counts,
            'sample': df.head(5).fillna('').astype(str).to_dict(orient='records'),
            'problem_type': detect_problem_type(df),
            'target_candidates': suggest_target_columns(df),
        }
    
    def export_csv(self, output_path: str) -> str:
        """
        Export current DataFrame to CSV (on-demand only).
        
        Args:
            output_path: Destination path for CSV export
            
        Returns:
            output_path (confirmed)
            
        Raises:
            ValueError: If no DataFrame in kernel
        """
        df = self.globals_dict.get('df')
        if df is None or not isinstance(df, pd.DataFrame):
            raise ValueError("No DataFrame in kernel")
        
        df.to_csv(output_path, index=False)
        return output_path
    
    def cleanup(self) -> None:
        """Free memory resources."""
        self.globals_dict.clear()
        self._df_checkpoint = None
        self.code_history.clear()
