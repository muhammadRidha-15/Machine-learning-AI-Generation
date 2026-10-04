"""
PythonKernel - Persistent Python execution kernel for single session.
Maintains DataFrame state across multiple step executions (Jupyter-like).
"""

import pandas as pd
import numpy as np
from datetime import datetime
from typing import Dict, Any, List, Optional, cast
import warnings
import builtins

from core.profiling import build_profile
from utils.validator import FORBIDDEN_IMPORTS

warnings.filterwarnings('ignore')


def create_safe_builtins() -> Dict[str, Any]:
    """
    Buat dictionary __builtins__ aman untuk sandbox execution.
    Membuang fungsi I/O dan eksekusi dinamis berbahaya, serta membatasi runtime __import__.
    """
    safe_builtins = builtins.__dict__.copy()

    dangerous_builtins = [
        "open", "eval", "exec", "compile",
        "breakpoint", "exit", "quit", "input", "help"
    ]
    for name in dangerous_builtins:
        safe_builtins.pop(name, None)

    real_import = safe_builtins.get("__import__", builtins.__import__)

    def safe_import(name: str, *args: Any, **kwargs: Any) -> Any:
        root_module = name.split(".")[0]
        if root_module in FORBIDDEN_IMPORTS:
            raise ImportError(f"Import '{root_module}' dilarang dalam sandbox kernel.")
        return real_import(name, *args, **kwargs)

    safe_builtins["__import__"] = safe_import
    return safe_builtins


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
        self.target_column: Optional[str] = None
        self.globals_dict: Dict[str, Any] = {
            '__builtins__': create_safe_builtins(),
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
    
    def _ensure_model_context(self) -> None:
        """Safety net: Ensure 'model', 'X_test', 'y_test' exist in kernel namespace for evaluation and plot steps."""
        if 'model' in self.globals_dict and self.globals_dict['model'] is not None:
            return

        df_curr = self.globals_dict.get('df')
        if df_curr is None or not hasattr(df_curr, 'columns') or len(df_curr) == 0:
            return

        target = self.target_column
        if not target or target not in df_curr.columns:
            target = df_curr.columns[-1]

        exclude_cols = [target, 'split_set'] + [
            c for c in df_curr.columns
            if c.lower() == 'id'
            or c.lower().endswith('_id')
            or c.lower().startswith('id_')
            or c.lower().startswith('student_id')
            or c.lower().startswith('final_grade')
        ]
        feature_cols = [c for c in df_curr.columns if c not in exclude_cols]

        if not feature_cols:
            return

        if 'split_set' in df_curr.columns and (df_curr['split_set'] == 'test').any():
            train_mask = df_curr['split_set'] == 'train'
            test_mask = df_curr['split_set'] == 'test'
            X_tr = df_curr.loc[train_mask, feature_cols]
            y_tr = df_curr.loc[train_mask, target]
            X_te = df_curr.loc[test_mask, feature_cols]
            y_te = df_curr.loc[test_mask, target]
        else:
            n_samples = len(df_curr)
            if n_samples >= 5:
                n_train = int(n_samples * 0.8)
                rng = np.random.RandomState(42)
                shuffled = rng.permutation(n_samples)
                train_idx = df_curr.index[shuffled[:n_train]]
                test_idx = df_curr.index[shuffled[n_train:]]

                X_tr = df_curr.loc[train_idx, feature_cols]
                y_tr = df_curr.loc[train_idx, target]
                X_te = df_curr.loc[test_idx, feature_cols]
                y_te = df_curr.loc[test_idx, target]
            else:
                X_tr = df_curr[feature_cols]
                y_tr = df_curr[target]
                X_te = X_tr
                y_te = y_tr

        self.globals_dict.setdefault('X_train', X_tr)
        self.globals_dict.setdefault('y_train', y_tr)
        self.globals_dict.setdefault('X_test', X_te)
        self.globals_dict.setdefault('y_test', y_te)
        self.globals_dict.setdefault('target_col', target)
        self.globals_dict.setdefault('target_column', target)
        self.globals_dict.setdefault('feature_cols', feature_cols)

        is_classif = not pd.api.types.is_numeric_dtype(df_curr[target]) or df_curr[target].nunique() <= 10
        if is_classif:
            from sklearn.ensemble import RandomForestClassifier
            m = RandomForestClassifier(n_estimators=50, random_state=42)
        else:
            from sklearn.ensemble import RandomForestRegressor
            m = RandomForestRegressor(n_estimators=50, random_state=42)

        try:
            X_fit = X_tr.copy()
            for col in X_fit.columns:
                if not pd.api.types.is_numeric_dtype(X_fit[col]):
                    X_fit[col] = X_fit[col].fillna("Missing").astype(str)
            if not all(pd.api.types.is_numeric_dtype(X_fit[c]) for c in X_fit.columns):
                X_fit = pd.get_dummies(X_fit, drop_first=True)
            for col in X_fit.columns:
                if pd.api.types.is_numeric_dtype(X_fit[col]):
                    median_val = X_fit[col].median() if not X_fit[col].dropna().empty else 0
                    X_fit[col] = X_fit[col].fillna(median_val)
                else:
                    X_fit[col] = cast(pd.Series, pd.to_numeric(X_fit[col], errors="coerce")).fillna(0)

            if is_classif:
                from sklearn.preprocessing import LabelEncoder
                y_fit = LabelEncoder().fit_transform(y_tr.astype(str))
            else:
                y_fit = cast(pd.Series, pd.to_numeric(y_tr, errors="coerce")).fillna(0).values

            m.fit(X_fit, y_fit)
            self.globals_dict['model'] = m
        except Exception:
            pass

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
            
            # Safety net: ensure model context for evaluation/plot steps
            self._ensure_model_context()

            # Execute code in kernel namespace
            exec(code, self.globals_dict)

            duration_ms = int((time() - start) * 1000)

            # Automatic Matplotlib plot capture
            plots = []
            if '__plot_base64__' in self.globals_dict and self.globals_dict['__plot_base64__']:
                plots.append(str(self.globals_dict.pop('__plot_base64__')))
            elif 'plot_base64' in self.globals_dict and self.globals_dict['plot_base64']:
                plots.append(str(self.globals_dict['plot_base64']))

            try:
                import matplotlib.pyplot as plt
                if plt.get_fignums():
                    import io as _io, base64 as _b64
                    buf = _io.BytesIO()
                    plt.savefig(buf, format='png', bbox_inches='tight', dpi=100)
                    buf.seek(0)
                    img_b64 = 'data:image/png;base64,' + _b64.b64encode(buf.read()).decode('utf-8')
                    plots.append(img_b64)
                    plt.close('all')
            except Exception:
                pass

            # Safety net: validate target column was not dropped
            df_after = self.globals_dict.get('df')
            if (
                self.target_column
                and df_after is not None
                and hasattr(df_after, 'columns')
                and self.target_column not in df_after.columns
            ):
                self.rollback_df()
                return {
                    'success': False,
                    'stdout': stdout_capture.getvalue(),
                    'stderr': f"SAFETY NET: Target column '{self.target_column}' was dropped by this step. "
                              f"DataFrame rolled back. Kolom target harus tetap ada di df setelah setiap step preprocessing.",
                    'execution_time_ms': duration_ms,
                }

            # Record successful execution
            self.code_history.append(code)
            
            return {
                'success': True,
                'stdout': stdout_capture.getvalue(),
                'stderr': '',
                'execution_time_ms': duration_ms,
                'plots': plots,
            }
        
        except Exception as e:
            import traceback
            duration_ms = int((time() - start) * 1000)

            # Rollback DataFrame on error
            self.rollback_df()

            err_details = stderr_capture.getvalue()
            tb = traceback.format_exc()
            full_stderr = f"{err_details}\n{tb}".strip() if err_details else tb.strip()

            return {
                'success': False,
                'stdout': stdout_capture.getvalue(),
                'stderr': full_stderr if full_stderr else str(e),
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

        profile = build_profile(df)

        secondary_profiles = {}
        for var_name, var_val in self.globals_dict.items():
            if var_name != 'df' and isinstance(var_val, pd.DataFrame) and not var_name.startswith('_') and not var_name.startswith('X_') and not var_name.startswith('y_'):
                try:
                    secondary_profiles[var_name] = build_profile(var_val)
                except Exception:
                    pass

        profile['secondary_profiles'] = secondary_profiles
        return profile

    def get_preview(self, limit: int = 10, offset: int = 0, df_name: str = "df") -> Optional[Dict[str, Any]]:
        """
        Extract real-time DataFrame preview rows without writing to disk.

        Args:
            limit: Maximum number of rows to return (default 10)
            offset: Starting row index (default 0)
            df_name: Name of the DataFrame variable in kernel (default "df")

        Returns:
            Dict containing shape, columns, dtypes, total_rows, total_columns, data sample rows
            None if df is not available.
        """
        df = self.globals_dict.get(df_name)

        if (df is None or not isinstance(df, pd.DataFrame)) and (df_name.endswith(".csv") or "/" in df_name or "\\" in df_name):
            try:
                df = read_csv_robust(df_name)
            except Exception:
                df = None

        if df is None or not isinstance(df, pd.DataFrame):
            return None

        total_rows = int(df.shape[0])
        total_cols = int(df.shape[1])

        sliced_df = df.iloc[offset : offset + limit]
        preview_rows = sliced_df.fillna("").astype(str).to_dict(orient="records")

        return {
            "shape": [total_rows, total_cols],
            "columns": [str(c) for c in df.columns],
            "dtypes": {str(k): str(v) for k, v in df.dtypes.to_dict().items()},
            "total_rows": total_rows,
            "total_columns": total_cols,
            "limit": limit,
            "offset": offset,
            "data": preview_rows,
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
    
    def reset(self) -> None:
        """Reset DataFrame and kernel state back to initial CSV load."""
        self.last_activity = datetime.now()
        self._df_checkpoint = None
        self.code_history.clear()
        self.globals_dict = {
            '__builtins__': create_safe_builtins(),
            'pd': pd,
            'np': np,
            'df': read_csv_robust(self.csv_path),
        }

    def cleanup(self) -> None:
        """Free memory resources."""
        self.globals_dict.clear()
        self._df_checkpoint = None
        self.code_history.clear()
