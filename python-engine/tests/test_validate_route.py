from fastapi.testclient import TestClient

from main import app


client = TestClient(app)


def test_validate_reuses_script_validator_without_execution():
    response = client.post("/validate", json={"template": "x = {{value}}", "code": "import os\nx = 1"})
    assert response.status_code == 200
    body = response.json()
    assert body["valid"] is False
    assert any(reason["code"] == "script_rejected" for reason in body["reasons"])


def test_validate_rejects_placeholder_in_string():
    response = client.post("/validate", json={"template": "x = '{{value}}'", "code": "x = 'literal'"})
    assert response.status_code == 200
    assert response.json()["valid"] is False
    assert response.json()["reasons"][0]["code"] == "placeholder_position"
