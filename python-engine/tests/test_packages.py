import os
import subprocess
import sys
from pathlib import Path
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from main import app
from routers import packages as packages_router

client = TestClient(app)


def test_requirements_pin_required_boosting_packages():
    requirements = Path(__file__).resolve().parents[1] / "requirements.txt"
    dependencies = {
        line.strip()
        for line in requirements.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    }

    assert {"xgboost==2.1.1"}.issubset(dependencies)
    assert not any(line.startswith(("lightgbm==", "catboost==")) for line in dependencies)


def test_requirements_pin_catalog_default_packages():
    requirements = Path(__file__).resolve().parents[1] / "requirements.txt"
    dependencies = {
        line.strip()
        for line in requirements.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    }

    assert {
        "imbalanced-learn==0.14.2",
        "stopwordsiso==0.7.1",
        "PySastrawi==1.2.1",
        "vaderSentiment==3.3.2",
    }.issubset(dependencies)


def test_list_packages():
    response = client.post("/packages/list")
    assert response.status_code == 200
    data = response.json()
    assert "packages" in data
    assert "python_version" in data
    assert "environment_path" in data

    packages = data["packages"]
    assert isinstance(packages, list)
    assert len(packages) > 0

    req_names = {p["name"].lower() for p in packages if p["is_required"]}
    assert {"pandas", "scikit-learn", "xgboost"}.issubset(req_names)
    assert {"lightgbm", "catboost"}.isdisjoint(req_names)

    optional_names = {p["name"].lower() for p in packages if p["is_optional"]}
    assert {"xgboost", "prophet", "statsmodels", "scikit-surprise"}.isdisjoint(optional_names)

    by_name = {p["name"].lower(): p for p in packages}
    assert by_name["scikit-learn"]["import_name"] == "sklearn"
    assert by_name["imbalanced-learn"]["import_name"] == "imblearn"
    assert by_name["imbalanced-learn"]["steps"] == ["class_balancing"]
    assert "text_cleaning" in by_name["stopwordsiso"]["steps"]


@pytest.mark.parametrize("package_name", ["xgboost", "XGBoost==2.1.1"])
def test_required_boosting_packages_cannot_be_uninstalled(package_name):
    response = client.post("/packages/uninstall", json={"package_name": package_name})

    assert response.status_code == 400
    assert response.json()["detail"] == (
        f"Package '{package_name.split('=')[0].lower()}' is required and cannot be uninstalled."
    )


def test_uninstall_normalizes_validated_package_name(monkeypatch):
    commands: list[list[str]] = []

    def run_pip(command, **_kwargs):
        commands.append(command)
        return subprocess.CompletedProcess(command, returncode=0, stdout="Uninstalled shap")

    monkeypatch.setattr(packages_router.subprocess, "run", run_pip)

    response = client.post("/packages/uninstall", json={"package_name": "shap==0.46.0"})

    assert response.status_code == 200
    assert response.json()["package_name"] == "shap"
    assert commands == [[sys.executable, "-m", "pip", "uninstall", "-y", "shap"]]
