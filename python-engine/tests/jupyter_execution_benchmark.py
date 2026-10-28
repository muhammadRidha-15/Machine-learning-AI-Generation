"""Repeatable, non-gating baseline measurement for Jupyter StepCard execution.

Run from the repository root:
    python python-engine/tests/jupyter_execution_benchmark.py --runs 5
"""

from __future__ import annotations

import argparse
import json
import platform
import statistics
import sys
import tempfile
import time
from importlib.metadata import version
from pathlib import Path
from typing import Any

import pandas as pd


ENGINE_ROOT = Path(__file__).resolve().parents[1]
if str(ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(ENGINE_ROOT))

from core.session_manager import SessionManager


SMALL_DATASET_ROWS = 100
STEP_CODE = "df['feature_scaled'] = df['feature'] * 2"


def _summary(samples: list[float]) -> dict[str, float]:
    return {
        "median_ms": round(statistics.median(samples), 2),
        "min_ms": round(min(samples), 2),
        "max_ms": round(max(samples), 2),
    }


def measure_jupyter_execution(runs: int) -> dict[str, Any]:
    """Measure cold session startup and one small stateful StepCard execution."""
    startup_samples: list[float] = []
    execute_samples: list[float] = []

    with tempfile.TemporaryDirectory(prefix="mlflow-jupyter-benchmark-") as temp_dir:
        csv_path = Path(temp_dir) / "small-dataset.csv"
        pd.DataFrame(
            {
                "feature": range(SMALL_DATASET_ROWS),
                "target": [value % 2 for value in range(SMALL_DATASET_ROWS)],
            }
        ).to_csv(csv_path, index=False)

        for _ in range(runs):
            manager = SessionManager(mode="jupyter", start_cleanup_thread=False)
            try:
                startup_started = time.perf_counter()
                session_id, _ = manager.create_session(str(csv_path), "target")
                startup_samples.append((time.perf_counter() - startup_started) * 1000)

                execute_started = time.perf_counter()
                result = manager.execute_step(session_id, STEP_CODE)
                execute_samples.append((time.perf_counter() - execute_started) * 1000)
                if not result["success"]:
                    raise RuntimeError(result["stderr"])
            finally:
                manager.shutdown()

    return {
        "dataset": {"rows": SMALL_DATASET_ROWS, "columns": 2},
        "runs": runs,
        "startup": _summary(startup_samples),
        "execute": _summary(execute_samples),
        "environment": {
            "platform": platform.platform(),
            "python": platform.python_version(),
            "pandas": pd.__version__,
            "ipykernel": version("ipykernel"),
            "jupyter_client": version("jupyter_client"),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, default=5, help="Independent cold-start samples to collect.")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be at least 1")
    print(json.dumps(measure_jupyter_execution(args.runs), indent=2))


if __name__ == "__main__":
    main()
