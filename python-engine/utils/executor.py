import subprocess
import tempfile
import time
import os
import uuid

from core.diagnostics_context import emit


class ExecutionResult:
    def __init__(self, success: bool, stdout: str = "", stderr: str = "",
                 output_csv_path: str | None = None, duration_ms: int = 0):
        self.success = success
        self.stdout = stdout
        self.stderr = stderr
        self.output_csv_path = output_csv_path
        self.duration_ms = duration_ms


def run_in_sandbox(script: str, csv_path: str, timeout: int = 30) -> ExecutionResult:
    """Jalankan script Python dalam subprocess terisolasi dengan timeout."""
    temp_dir = tempfile.gettempdir()
    out_id = uuid.uuid4().hex[:8]
    output_csv = os.path.join(temp_dir, f"skripsiml_out_{out_id}.csv")

    wrapped = f"""import pandas as pd
import numpy as np
import json
import warnings
warnings.filterwarnings('ignore')

df = pd.read_csv(r'{csv_path}')

# ── USER SCRIPT ──
{script}
# ── END ──

df.to_csv(r'{output_csv}', index=False)
print("__EXEC_SUCCESS__")
"""

    script_path = None
    start = time.time()

    try:
        with tempfile.NamedTemporaryFile(
            suffix=".py", mode="w", delete=False, encoding="utf-8"
        ) as f:
            f.write(wrapped)
            script_path = f.name

        result = subprocess.run(
            ["python", script_path],
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        duration_ms = int((time.time() - start) * 1000)
        success = "__EXEC_SUCCESS__" in result.stdout

        if not success:
            emit("step_execution", "execution", "failed")
        return ExecutionResult(
            success=success,
            stdout=result.stdout.replace("__EXEC_SUCCESS__", "").strip(),
            stderr=result.stderr.strip(),
            output_csv_path=output_csv if success else None,
            duration_ms=duration_ms,
        )

    except subprocess.TimeoutExpired:
        emit("step_execution", "execution", "failed", error_code="timeout", cause_category="timeout")
        return ExecutionResult(
            success=False,
            stderr=f"Execution timeout ({timeout}s)",
            duration_ms=timeout * 1000,
        )
    except Exception as e:
        emit("step_execution", "execution", "failed")
        duration_ms = int((time.time() - start) * 1000)
        return ExecutionResult(
            success=False,
            stderr=str(e),
            duration_ms=duration_ms,
        )
    finally:
        if script_path and os.path.exists(script_path):
            os.unlink(script_path)
