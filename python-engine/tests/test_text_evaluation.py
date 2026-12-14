"""End-to-end sentiment text pipeline: cleaning -> split -> TF-IDF -> train -> evaluate (TICK-948)."""

import json
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.engine import ExecutionEngine
from core.session_manager import SessionManager
from core.trainer import train_model

FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "sentiment_reviews.csv")

CLEANING = "\n".join([
    "target_column = 'label'",
    "text_col = 'review_text'",
    "df[text_col] = df[text_col].astype('string').fillna('')",
    "df[text_col] = df[text_col].str.lower()",
    "df[text_col] = df[text_col].str.replace(r'https?://\\S+|www\\.\\S+', ' ', regex=True)",
    "df[text_col] = df[text_col].str.replace(r'@\\w+|#\\w+', ' ', regex=True)",
    "df[text_col] = df[text_col].str.replace(r'[^0-9a-zA-Z\\s]', ' ', regex=True)",
    "df[text_col] = df[text_col].str.replace(r'\\s+', ' ', regex=True).str.strip()",
    "df = df[df[text_col] != '']",
])

SPLIT = "\n".join([
    "from sklearn.model_selection import train_test_split",
    "train_idx, test_idx = train_test_split(",
    "    df.index, test_size=0.2, random_state=42, stratify=df[target_column]",
    ")",
    "df['split_set'] = 'test'",
    "df.loc[train_idx, 'split_set'] = 'train'",
])

VECTORIZATION = "\n".join([
    "from sklearn.feature_extraction.text import TfidfVectorizer",
    "import pandas as pd",
    "",
    "class RecordingTfidfVectorizer(TfidfVectorizer):",
    "    def fit(self, raw_documents, y=None):",
    "        self.fit_rows_ = int(len(raw_documents))",
    "        return super().fit(raw_documents, y)",
    "",
    "is_train = df['split_set'] == 'train'",
    "series = df[text_col].astype('string').fillna('')",
    "vectorizer = RecordingTfidfVectorizer(",
    "    max_features=2000, ngram_range=(1, 2), min_df=2, lowercase=True, stop_words=None",
    ")",
    "vectorizer.fit(series.loc[is_train])",
    "matrix = vectorizer.transform(series)",
    "columns = [f'tfidf_{name}' for name in vectorizer.get_feature_names_out()]",
    "vectorized = pd.DataFrame(matrix.toarray(), index=df.index, columns=columns)",
    "print(f'FIT_ROWS={vectorizer.fit_rows_}')",
    "print(f'TRAIN_ROWS={int(is_train.sum())}')",
    "df = pd.concat([df.drop(columns=[text_col]), vectorized], axis=1)",
])

TRAINING = "\n".join([
    "from sklearn.linear_model import LogisticRegression",
    "from sklearn.preprocessing import LabelEncoder",
    "feature_cols = [c for c in df.columns if c not in (target_column, 'split_set')]",
    "label_encoder = LabelEncoder()",
    "y = label_encoder.fit_transform(df[target_column].astype(str))",
    "is_train = df['split_set'] == 'train'",
    "X_train, X_test = df.loc[is_train, feature_cols], df.loc[~is_train, feature_cols]",
    "y_train, y_test = y[is_train.to_numpy()], y[~is_train.to_numpy()]",
    "model = LogisticRegression(max_iter=1000)",
    "model.fit(X_train, y_train)",
])

EVALUATION = "\n".join([
    "import json",
    "from sklearn.metrics import (",
    "    accuracy_score, precision_score, recall_score, f1_score, confusion_matrix,",
    ")",
    "y_pred = model.predict(X_test)",
    "df['prediction_' + target_column] = model.predict(df[feature_cols])",
    "accuracy = accuracy_score(y_test, y_pred)",
    "precision = precision_score(y_test, y_pred, average='weighted', zero_division=0)",
    "recall = recall_score(y_test, y_pred, average='weighted', zero_division=0)",
    "f1 = f1_score(y_test, y_pred, average='weighted', zero_division=0)",
    "cm = confusion_matrix(y_test, y_pred).tolist()",
    "print(f'Accuracy: {accuracy:.4f}')",
    "print(f'Precision (weighted): {precision:.4f}')",
    "print(f'Recall (weighted): {recall:.4f}')",
    "print(f'F1-Score (weighted): {f1:.4f}')",
    "print('Confusion Matrix:')",
    "print(confusion_matrix(y_test, y_pred))",
    "print('METRICS_JSON=' + json.dumps({",
    "    'f1_weighted': f1, 'accuracy': accuracy, 'precision': precision, 'recall': recall,",
    "    'cm': cm, 'test_rows': int(len(y_test)),",
    "}))",
])


@pytest.fixture
def engine():
    manager = SessionManager(idle_timeout_minutes=5)
    yield ExecutionEngine(manager=manager)
    manager.shutdown()


def _run(engine, session_id, code):
    result = engine.execute_session_step(session_id, code)
    assert result["success"] is True, result.get("stderr")
    return result


def test_sentiment_fixture_reports_honest_f1_and_train_only_vectorizer(engine):
    session_id, profile = engine.create_session(FIXTURE)
    assert "review_text" in profile["text_cols"]

    _run(engine, session_id, CLEANING)
    _run(engine, session_id, SPLIT)

    vectorized = _run(engine, session_id, VECTORIZATION)
    stdout = vectorized["stdout"]
    fit_rows = int(stdout.split("FIT_ROWS=")[1].splitlines()[0])
    train_rows = int(stdout.split("TRAIN_ROWS=")[1].splitlines()[0])
    assert train_rows > 0
    assert fit_rows == train_rows, "TF-IDF hanya boleh fit pada baris split_set == 'train'"
    assert train_rows < 66

    _run(engine, session_id, TRAINING)
    evaluated = _run(engine, session_id, EVALUATION)

    payload = json.loads(evaluated["stdout"].split("METRICS_JSON=")[1].splitlines()[0])
    f1 = payload["f1_weighted"]
    assert 0.0 <= f1 <= 1.0 and f1 == f1
    for key in ("accuracy", "precision", "recall"):
        assert 0.0 <= payload[key] <= 1.0
    assert len(payload["cm"]) >= 2
    assert sum(sum(row) for row in payload["cm"]) == payload["test_rows"]

    preview = engine.get_session_preview(session_id, limit=5)
    columns = preview["columns"]
    assert "prediction_label" in columns
    assert "review_text" not in columns
    assert any(name.startswith("tfidf_") for name in columns)


def test_sentiment_fixture_training_persists_artifact_with_f1_and_confusion_matrix():
    result = train_model(
        csv_path=FIXTURE,
        target_column="label",
        problem_type="classification",
        algorithm="LogisticRegression",
        text_columns=["review_text"],
        text_params={"max_features": 500},
    )
    try:
        assert result["success"] is True
        assert 0.0 <= result["metrics"]["f1_weighted"] <= 1.0
        assert result["confusion_matrix"] is not None
        assert os.path.exists(result["model_path"])
    finally:
        model_path = result.get("model_path")
        if model_path and os.path.exists(model_path):
            os.remove(model_path)
