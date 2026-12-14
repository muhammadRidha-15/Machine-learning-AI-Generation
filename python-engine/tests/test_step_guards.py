"""Guardrail tests for text step scripts (TICK-948)."""

from fastapi.testclient import TestClient

from main import app
from utils.step_guards import guard_reasons

client = TestClient(app)


def _vectorization(fit_call: str, max_features: int | None = 2000, extra_config: str = "") -> str:
    config = "" if max_features is None else f"max_features={max_features}, "
    return "\n".join([
        "from sklearn.feature_extraction.text import TfidfVectorizer",
        "import pandas as pd",
        "text_col = 'review_text'",
        "is_train = df['split_set'] == 'train'",
        "series = df[text_col].astype('string').fillna('')",
        f"vectorizer = TfidfVectorizer({extra_config}{config}min_df=2, lowercase=True)",
        fit_call,
        "matrix = vectorizer.transform(series)",
        "columns = [f'tfidf_{name}' for name in vectorizer.get_feature_names_out()]",
        "vectorized = pd.DataFrame(matrix.toarray(), index=df.index, columns=columns)",
        "df = pd.concat([df.drop(columns=[text_col]), vectorized], axis=1)",
    ])


def test_train_gated_fit_is_accepted():
    for fit_call in [
        "vectorizer.fit(series.loc[is_train])",
        "vectorizer.fit(series[df['split_set'] == 'train'])",
        "vectorizer.fit(X_train[text_col])",
    ]:
        assert guard_reasons("text_vectorization", _vectorization(fit_call)) == []


def test_full_df_fit_is_rejected():
    for fit_call in [
        "vectorizer.fit(series)",
        "vectorizer.fit(df[text_col].fillna(''))",
        "vectorizer.fit(raw_documents=series)",
        "vectorizer.fit(X=df[text_col])",
        "matrix = vectorizer.fit_transform(series)",
        "matrix = vectorizer.fit_transform(raw_documents=series)",
    ]:
        reasons = guard_reasons("text_vectorization", _vectorization(fit_call))
        assert reasons, fit_call
        assert any("split_set" in reason or "seluruh df" in reason for reason in reasons)


def test_keyword_gated_fit_is_accepted():
    for fit_call in [
        "vectorizer.fit(raw_documents=series[df['split_set'] == 'train'])",
        "vectorizer.fit_transform(X=series.loc[is_train])",
    ]:
        assert guard_reasons("text_vectorization", _vectorization(fit_call)) == []


def test_max_features_limit_is_enforced():
    reasons = guard_reasons("text_vectorization", _vectorization("vectorizer.fit(series.loc[is_train])", 6000))
    assert any("max_features=6000" in reason and "5000" in reason for reason in reasons)
    assert guard_reasons(
        "text_vectorization", _vectorization("vectorizer.fit(series.loc[is_train])", 5000)
    ) == []
    assert guard_reasons(
        "text_vectorization", _vectorization("vectorizer.fit(series.loc[is_train])", 100)
    ) == []


def test_unbounded_max_features_is_rejected():
    for config in ["-1", "0", "99"]:
        code = _vectorization(
            "vectorizer.fit(series.loc[is_train])", max_features=None, extra_config=f"max_features={config}, "
        )
        reasons = guard_reasons("text_vectorization", code)
        assert any("di luar batas" in reason for reason in reasons), config
    none_value = guard_reasons(
        "text_vectorization",
        _vectorization("vectorizer.fit(series.loc[is_train])", max_features=None, extra_config="max_features=None, "),
    )
    assert any("tidak valid" in reason and "max_features=None" in reason for reason in none_value)
    missing = guard_reasons(
        "text_vectorization", _vectorization("vectorizer.fit(series.loc[is_train])", max_features=None)
    )
    assert any("tanpa max_features" in reason for reason in missing)


def test_variable_max_features_is_accepted():
    code = _vectorization("vectorizer.fit(series.loc[is_train])", max_features=None).replace(
        "vectorizer = TfidfVectorizer(min_df=2, lowercase=True)",
        "max_features = max(100, min(int(max_features_param), 5000))\n"
        "vectorizer = TfidfVectorizer(max_features=max_features, min_df=2, lowercase=True)",
    )
    assert guard_reasons("text_vectorization", code) == []


def test_pre_split_script_without_train_gate_is_rejected():
    code = "\n".join([
        "from sklearn.feature_extraction.text import TfidfVectorizer",
        "vectorizer = TfidfVectorizer(max_features=2000)",
        "text = df['review_text'].fillna('')",
        "df['tfidf_len'] = text.str.len()",
    ])
    reasons = guard_reasons("text_vectorization", code)
    assert any("split_set" in reason for reason in reasons)


def test_non_text_steps_are_unchanged():
    code = _vectorization("vectorizer.fit(series)")
    assert guard_reasons("text_cleaning", code) == []
    assert guard_reasons(None, code) == []


def test_validate_route_applies_step_guard_only_when_step_type_is_sent():
    body = {"template": "", "code": _vectorization("vectorizer.fit(series)")}
    assert client.post("/validate", json=body).json()["valid"] is True
    response = client.post("/validate", json={**body, "step_type": "text_vectorization"}).json()
    assert response["valid"] is False
    assert any(reason["code"] == "step_guard" for reason in response["reasons"])
