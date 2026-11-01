import os
import sys
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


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
    assert "pandas" in req_names
    assert "scikit-learn" in req_names

    optional_names = {p["name"].lower() for p in packages if p["is_optional"]}
    assert {"prophet", "statsmodels", "scikit-surprise"}.isdisjoint(optional_names)
