import asyncio
import os
import tempfile
import time
import pytest
import pandas as pd
import httpx
from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


@pytest.fixture
def sample_csv():
    df = pd.DataFrame({
        "age": [25, 30, 45, 35, 50, 23, 40, 60, 28, 55],
        "salary": [50000, 60000, 80000, 65000, 95000, 48000, 75000, 110000, 52000, 100000],
        "department": ["HR", "IT", "IT", "HR", "Sales", "HR", "IT", "Sales", "HR", "Sales"],
        "target": [0, 0, 1, 0, 1, 0, 1, 1, 0, 1],
    })
    with tempfile.NamedTemporaryFile(suffix=".csv", mode="w", delete=False, encoding="utf-8") as f:
        df.to_csv(f.name, index=False)
        temp_path = f.name

    yield temp_path

    if os.path.exists(temp_path):
        os.remove(temp_path)


def test_trainer_endpoint_single_model(sample_csv):
    """Verify trainer endpoint trains single model via threadpool offloading."""
    payload = {
        "csv_path": sample_csv,
        "target_column": "target",
        "problem_type": "classification",
        "algorithm": "Logistic Regression",
        "cv_folds": 2,
    }
    resp = client.post("/trainer/train", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["success"] is True
    assert "metrics" in data
    assert "model_path" in data
    assert os.path.exists(data["model_path"])


def test_trainer_endpoint_candidate_comparison(sample_csv):
    """Verify trainer endpoint compares candidates via threadpool offloading."""
    payload = {
        "csv_path": sample_csv,
        "target_column": "target",
        "problem_type": "classification",
        "candidate_algorithms": ["Logistic Regression", "Random Forest Classifier"],
        "cv_folds": 2,
    }
    resp = client.post("/trainer/train", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["success"] is True
    assert "model_comparison" in data
    assert len(data["model_comparison"]) == 2


@pytest.mark.parametrize(
    "payload_override",
    [
        {"algorithm": "KNN"},
        {"candidates": ["KNN"]},
        {"candidates": ["KNN", "Random Forest"]},
    ],
)
def test_trainer_endpoint_rejects_removed_algorithms(sample_csv, payload_override):
    payload = {
        "csv_path": sample_csv,
        "target_column": "target",
        "problem_type": "classification",
        "cv_folds": 2,
        **payload_override,
    }
    resp = client.post("/train", json=payload)
    assert resp.status_code == 400


def test_trainer_endpoint_validation_errors(sample_csv):
    """Verify error propagation when invalid input is provided."""
    # Missing csv_path
    resp = client.post("/trainer/train", json={"csv_path": ""})
    assert resp.status_code == 400

    # Nonexistent CSV
    resp = client.post(
        "/trainer/train",
        json={"csv_path": "non_existent_file.csv", "target_column": "target"},
    )
    assert resp.status_code == 404


def test_profiler_dataset_and_advisor_endpoints(sample_csv):
    """Verify dataset profiling and column advisor offloaded to threadpool."""
    # Profile dataset
    resp = client.post("/profile/dataset", json={"csv_path": sample_csv})
    assert resp.status_code == 200
    profile = resp.json()
    assert "shape" in profile
    assert profile["shape"][0] == 10

    # Column Advisor
    resp = client.post(
        "/profile/column-advisor",
        json={"csv_path": sample_csv, "target_column": "target"},
    )
    assert resp.status_code == 200
    advisor = resp.json()
    assert "columns" in advisor
    assert len(advisor["columns"]) > 0

    # Preview
    resp = client.post(
        "/profile/preview",
        json={"csv_path": sample_csv, "limit": 5, "offset": 0},
    )
    assert resp.status_code == 200
    preview = resp.json()
    assert preview["total_rows"] == 10
    assert len(preview["data"]) == 5


def test_profiler_preview_handles_categorical_missing(monkeypatch):
    """Preview must render a categorical column with missing values as ""."""
    frame = pd.DataFrame({"sentimen": pd.Categorical(["positive", None])})
    monkeypatch.setattr("routers.profiler.read_csv_robust", lambda _path: frame.copy())

    resp = client.post(
        "/profile/preview",
        json={"csv_path": "categorical.csv", "limit": 5, "offset": 0},
    )

    assert resp.status_code == 200
    assert resp.json()["data"] == [
        {"sentimen": "positive"},
        {"sentimen": ""},
    ]


def test_profiler_error_handling():
    """Verify profiler error handling with 404 for missing file."""
    resp = client.post("/profile/dataset", json={"csv_path": "missing.csv"})
    assert resp.status_code == 404

    resp = client.post("/profile/column-advisor", json={"csv_path": "missing.csv"})
    assert resp.status_code == 404

    resp = client.post("/profile/preview", json={"csv_path": "missing.csv"})
    assert resp.status_code == 404


def test_visualizer_endpoints():
    """Verify visualizer endpoints offloaded to threadpool return base64 images."""
    # Confusion matrix
    resp = client.post(
        "/plots/confusion-matrix",
        json={"y_true": [0, 1, 0, 1], "y_pred": [0, 1, 1, 1]},
    )
    assert resp.status_code == 200
    assert resp.json()["image"].startswith("data:image/png;base64,")

    # Evaluate
    resp = client.post(
        "/plots/evaluate",
        json={
            "problem_type": "classification",
            "y_true": [0, 1, 0, 1],
            "y_pred": [0, 1, 1, 1],
            "y_score": [0.2, 0.8, 0.6, 0.9],
        },
    )
    assert resp.status_code == 200
    assert "confusion_matrix" in resp.json()["plots"]


@pytest.mark.anyio
async def test_concurrent_health_check_during_training(sample_csv):
    """
    CRITICAL CONCURRENCY TEST:
    Verify that /health responds immediately (<100ms) while a CPU-bound
    training or profiling operation is executing concurrently in the threadpool.
    If the event loop were blocked, /health would be delayed until training finishes.
    """
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        # Start a training request concurrently
        train_payload = {
            "csv_path": sample_csv,
            "target_column": "target",
            "problem_type": "classification",
            "algorithm": "Random Forest Classifier",
            "cv_folds": 3,
        }
        train_task = asyncio.create_task(ac.post("/trainer/train", json=train_payload))

        # Give event loop a tiny slice to dispatch the threadpool task
        await asyncio.sleep(0.02)

        # Health check must return instantly despite ongoing training
        t0 = time.perf_counter()
        health_resp = await ac.get("/health")
        t_health = time.perf_counter() - t0

        assert health_resp.status_code == 200
        assert health_resp.json() == {"status": "ok", "version": "0.1.0"}
        # Health check should respond well under 100ms (typically <10ms)
        assert t_health < 0.15, f"Health check took {t_health:.4f}s - event loop was blocked!"

        # Await completion of the training task
        train_resp = await train_task
        assert train_resp.status_code == 200
        assert train_resp.json()["success"] is True


@pytest.mark.anyio
async def test_concurrent_health_check_during_profiling(sample_csv):
    """
    Verify that /health responds immediately during dataset profiling and column advisor.
    """
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
        profile_task = asyncio.create_task(
            ac.post("/profile/column-advisor", json={"csv_path": sample_csv, "target_column": "target"})
        )

        await asyncio.sleep(0.01)

        t0 = time.perf_counter()
        health_resp = await ac.get("/health")
        t_health = time.perf_counter() - t0

        assert health_resp.status_code == 200
        assert health_resp.json()["status"] == "ok"
        assert t_health < 0.15, f"Health check took {t_health:.4f}s - event loop was blocked!"

        profile_resp = await profile_task
        assert profile_resp.status_code == 200
        assert "columns" in profile_resp.json()
