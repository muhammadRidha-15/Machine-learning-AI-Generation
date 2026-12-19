from fastapi.testclient import TestClient

from main import app


client = TestClient(app)


def test_validate_reuses_script_validator_without_execution():
    response = client.post("/validate", json={"template": "x = {{value}}", "code": "import os\nx = 1"})
    assert response.status_code == 200
    body = response.json()
    assert body["valid"] is False
    assert any(reason["code"] == "script_rejected" for reason in body["reasons"])


def test_validate_reports_validator_allowlist():
    from utils.validator import ALLOWED_IMPORTS

    body = client.post("/validate", json={"template": "", "code": "x = 1"}).json()
    assert body["allowed_imports"] == sorted(ALLOWED_IMPORTS)
    assert {"re", "imblearn", "xgboost"}.issubset(body["allowed_imports"])


def test_validate_rejects_placeholder_in_string():
    response = client.post("/validate", json={"template": "x = '{{value}}'", "code": "x = 'literal'"})
    assert response.status_code == 200
    assert response.json()["valid"] is False
    assert response.json()["reasons"][0]["code"] == "placeholder_position"

def test_validate_syntax_error_includes_line_compatibly():
    response = client.post("/validate", json={"template": "", "code": "x = 1\ndef broken(:\n"})
    assert response.status_code == 200
    body = response.json()
    assert body["valid"] is False
    reason = next(reason for reason in body["reasons"] if reason["code"] == "script_rejected")
    assert reason["line"] == 2
    assert "baris 2" in reason["message"]
    assert "position" in reason


def literals(step_type, code, *names):
    return client.post("/validate/parameter-literals", json={
        "step_type": step_type, "code": code, "names": names,
    })


def test_parameter_literals_require_recognized_unique_binding():
    imported = "from sklearn.ensemble import RandomForestClassifier as Forest\n"
    assert literals("training", imported + "model = Forest(max_depth=4)\nhelper(n_estimators=12)",
                    "max_depth", "n_estimators").json() == {"max_depth": 4}
    for code in [
        "helper(max_depth=2)",
        imported + "model = Forest(max_depth=2)\nother = Forest()",
        imported + "Forest = helper\nmodel = Forest(max_depth=2)",
        imported + "alias = Forest\nother = alias(max_depth=3)\nmodel = Forest(max_depth=2)",
        imported + "model = Forest(max_depth=2, **opts)",
        imported + "if enabled:\n    model = Forest(max_depth=2)",
        imported + "model = Forest(max_depth=1+2)",
    ]:
        response = literals("training", code, "max_depth")
        assert response.status_code == 200
        assert response.json() == {}
    assert literals("training", "import os", "max_depth").status_code == 422


def test_local_proof_for_merge_drop_balance_and_no_safe_outlier():
    cases = [
        ("drop_irrelevant", "from pandas import DataFrame\nclean = DataFrame.drop(df, columns=['identifier'])", {"columns": ["identifier"]}),
        ("class_balancing", "from sklearn.utils import resample\nbalanced = resample(df, n_samples=20, replace=True)", {"n_samples": 20, "replace": True}),
    ]
    for step, code, expected in cases:
        assert literals(step, code, *expected).json() == expected
    assert literals("drop_irrelevant", "clean = df.drop(columns=['identifier'])", "columns").json() == {}
    assert literals("outlier_removal", "clean = filter_rows(threshold=3)", "threshold").json() == {}


def test_local_proof_for_text_vectorization_and_conservative_text_cleaning():
    code = (
        "from sklearn.feature_extraction.text import TfidfVectorizer\n"
        "vec = TfidfVectorizer(max_features=2000, min_df=2, lowercase=True, stop_words='english')\n"
    )
    assert literals(
        "text_vectorization", code, "max_features", "min_df", "lowercase", "stop_words"
    ).json() == {
        "max_features": 2000,
        "min_df": 2,
        "lowercase": True,
        "stop_words": "english",
    }
    assert literals("text_cleaning", "df['review'] = df['review'].str.lower()", "lowercase").json() == {}
