"""
Tests for `data_labeling` execution contracts (TICK-956).

Each case runs real sandboxed code through ExecutionEngine (Jupyter kernel),
mirroring `test_engine.py`: the label step must produce >=2 non-empty classes,
keep the source column, and render one inline bar plot.
"""

import os
import sys

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.engine import ExecutionEngine
from core.session_manager import SessionManager


@pytest.fixture
def engine():
    manager = SessionManager(idle_timeout_minutes=5)
    yield ExecutionEngine(manager=manager)
    manager.shutdown()


def _write_csv(tmp_path, name, frame):
    path = tmp_path / name
    frame.to_csv(path, index=False, encoding="utf-8")
    return str(path)


def _labels(engine, session_id, column):
    preview = engine.get_session_preview(session_id, limit=50)
    return [row[column] for row in preview["data"]]


def test_binary_threshold_labeling_drops_numeric_source_and_plots(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "ratings.csv",
        pd.DataFrame({"review": ["a", "b", "c", "d"], "rating": [5, 2, 4, 1]}),
    )
    session_id, _ = engine.create_session(csv_path)

    result = engine.execute_session_step(
        session_id,
        "\n".join(
            [
                "import matplotlib.pyplot as plt",
                "target = 'sentiment'",
                "df[target] = df['rating'].apply(lambda v: 'positif' if v >= 4 else 'negatif')",
                "df = df.drop(columns=['rating'])",
                "if df[target].isna().any(): raise ValueError('Label kosong')",
                "if df[target].nunique() < 2: raise ValueError('Label hanya 1 kelas')",
                "df[target] = df[target].astype(str).str.strip().str.lower()",
                "print(df[target].value_counts().to_dict())",
                "df[target].value_counts().plot(kind='bar')",
                "plt.tight_layout(); plt.show(); plt.close()",
            ]
        ),
    )

    assert result["success"] is True, result["stderr"]
    assert result["plots"], "grafik batang wajib dihasilkan"
    assert "sentiment" in result["new_profile"]["columns"]
    assert "rating" not in result["new_profile"]["columns"]
    assert "review" in result["new_profile"]["columns"]
    labels = _labels(engine, session_id, "sentiment")
    assert set(labels) == {"positif", "negatif"}
    assert all(label.strip() for label in labels)


def test_keyword_rules_labeling_produces_multiple_classes(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "reviews.csv",
        pd.DataFrame(
            {
                "review": [
                    "produk bagus sekali",
                    "pengiriman lambat",
                    "barang rusak",
                    "pelayanan mantap",
                ]
            }
        ),
    )
    session_id, _ = engine.create_session(csv_path)

    result = engine.execute_session_step(
        session_id,
        "\n".join(
            [
                "import matplotlib.pyplot as plt",
                "POSITIVE = {'bagus', 'mantap', 'puas', 'suka'}",
                "NEGATIVE = {'jelek', 'lambat', 'rusak', 'parah'}",
                "def keyword_label(text):",
                "    words = set(str(text or '').lower().split())",
                "    if words & POSITIVE: return 'positif'",
                "    if words & NEGATIVE: return 'negatif'",
                "    return 'netral'",
                "df['sentiment'] = df['review'].map(keyword_label)",
                "if df['sentiment'].nunique() < 2: raise ValueError('Label hanya 1 kelas')",
                "print(df['sentiment'].value_counts().to_dict())",
                "df['sentiment'].value_counts().plot(kind='bar')",
                "plt.show()",
            ]
        ),
    )

    assert result["success"] is True, result["stderr"]
    assert result["plots"]
    assert "review" in result["new_profile"]["columns"]
    labels = _labels(engine, session_id, "sentiment")
    assert set(labels) == {"positif", "negatif"}
    assert len(labels) == 4


def test_lexicon_sentiment_handles_indonesian_negation_and_english_vader(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "mixed_reviews.csv",
        pd.DataFrame(
            {
                "review": [
                    "produk ini bagus",
                    "tidak bagus",
                    "this product is great",
                    "this is terrible",
                ]
            }
        ),
    )
    session_id, _ = engine.create_session(csv_path)

    result = engine.execute_session_step(
        session_id,
        "\n".join(
            [
                "import matplotlib.pyplot as plt",
                "from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer",
                "analyzer = SentimentIntensityAnalyzer()",
                "POSITIVE = {'bagus', 'baik', 'senang', 'puas', 'suka', 'mantap'}",
                "NEGATIVE = {'jelek', 'buruk', 'kecewa', 'parah', 'lambat', 'mahal', 'rusak'}",
                "NEGATIONS = {'tidak', 'bukan', 'kurang', 'jangan', 'belum'}",
                "def lexicon_score(text):",
                "    words = str(text or '').lower().split()",
                "    score = 0",
                "    for index, word in enumerate(words):",
                "        value = 1 if word in POSITIVE else -1 if word in NEGATIVE else 0",
                "        if value and index > 0 and words[index - 1] in NEGATIONS:",
                "            value = -value",
                "        score += value",
                "    return score",
                "def sentiment_label(text):",
                "    score = lexicon_score(text)",
                "    if score > 0: return 'positif'",
                "    if score < 0: return 'negatif'",
                "    compound = analyzer.polarity_scores(str(text or ''))['compound']",
                "    if compound >= 0.05: return 'positif'",
                "    if compound <= -0.05: return 'negatif'",
                "    return 'netral'",
                "df['sentiment'] = df['review'].map(sentiment_label)",
                "if df['sentiment'].nunique() < 2: raise ValueError('Label hanya 1 kelas')",
                "print(df[['review', 'sentiment']].to_dict(orient='records'))",
                "df['sentiment'].value_counts().plot(kind='bar')",
                "plt.show()",
            ]
        ),
    )

    assert result["success"] is True, result["stderr"]
    assert result["plots"]
    preview = engine.get_session_preview(session_id, limit=10)
    mapping = {row["review"]: row["sentiment"] for row in preview["data"]}
    assert mapping["produk ini bagus"] == "positif"
    assert mapping["tidak bagus"] == "negatif"
    assert mapping["this product is great"] == "positif"
    assert mapping["this is terrible"] == "negatif"


# --- TICK-965: general data_labeling contract ---

import json

from core import data_labeling as dl

FIXTURE_STRESS = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "fixtures",
    "social_media_impact_on_life.csv",
)


@pytest.fixture(autouse=True)
def _reset_labeling_state():
    dl.reset_state()
    yield
    dl.reset_state()


def _marker_payload(stdout, marker):
    for line in stdout.splitlines():
        if line.startswith(marker + " "):
            return json.loads(line[len(marker) + 1:])
    raise AssertionError(f"marker {marker} not found in stdout:\n{stdout}")


def test_threshold_ge_and_gt_counts_drop_source_nan_on_dataset():
    frame = pd.read_csv(FIXTURE_STRESS)
    dl.reset_state()
    ge = dl.apply_threshold_labeling(
        frame, "Stress_Level", "Perceived_Stress_Score", 27, ">=", "high", "normal",
        source_kind="numeric",
    )
    assert ge["Stress_Level"].value_counts().to_dict() == {"normal": 4226, "high": 228}
    assert len(ge) == 4454
    assert "Perceived_Stress_Score" not in ge.columns
    assert not ge["Stress_Level"].isna().any()
    assert "Perceived_Stress_Score" in dl.excluded_features()

    dl.reset_state()
    gt = dl.apply_threshold_labeling(
        frame, "Stress_Level", "Perceived_Stress_Score", 27, ">", "high", "normal",
        source_kind="numeric",
    )
    assert gt["Stress_Level"].value_counts().to_dict() == {"normal": 4273, "high": 181}
    assert len(gt) == 4454
    assert not gt["Stress_Level"].isna().any()


def test_threshold_rejects_bad_operator_and_non_numeric_threshold():
    frame = pd.DataFrame({"score": [1.0, 2.0, 3.0], "text": ["a", "b", "c"]})
    with pytest.raises(ValueError, match="Operator"):
        dl.apply_threshold_labeling(frame, "label", "score", 2, "==", "high", "low")
    with pytest.raises(ValueError, match="Threshold"):
        dl.apply_threshold_labeling(frame, "label", "score", "2", ">=", "high", "low")
    with pytest.raises(ValueError, match="Threshold"):
        dl.apply_threshold_labeling(frame, "label", "score", float("nan"), ">=", "high", "low")


def test_mapping_reports_empty_unmatched_and_only_explicit_fallback_labels_them():
    frame = pd.DataFrame({"kepuasan": ["a", None, "zzz", "b", "b"], "x": [1, 2, 3, 4, 5]})
    dl.reset_state()
    out = dl.apply_mapping_labeling(
        frame, "label", "kepuasan", {"a": "positif", "b": "negatif"},
        source_kind="category",
    )
    assert out["label"].tolist() == ["positif", "negatif", "negatif"]
    assert "kepuasan" not in out.columns
    assert "kepuasan" in dl.excluded_features()

    dl.reset_state()
    fallback = dl.apply_mapping_labeling(
        frame, "label", "kepuasan", {"a": "positif", "b": "negatif"},
        fallback_label="netral", source_kind="category",
    )
    assert fallback["label"].tolist() == ["positif", "netral", "netral", "negatif", "negatif"]


def test_mapping_report_counts_examples_and_fallback(capsys):
    frame = pd.DataFrame({"kepuasan": ["a", None, "zzz", "b", "b"]})
    dl.reset_state()
    dl.apply_mapping_labeling(frame, "label", "kepuasan", {"a": "positif", "b": "negatif"})
    report = _marker_payload(capsys.readouterr().out, dl.REPORT_MARKER)
    assert report["empty_text_count"] == 1
    assert report["unmatched_count"] == 1
    assert report["dropped_empty_text"] == 1
    assert report["dropped_unmatched"] == 1
    assert report["empty_examples"][0]["index"] == 1
    assert report["unmatched_examples"][0]["value"] == "zzz"
    assert report["fallback_label"] is None
    assert report["fallback_count"] == 0

    dl.reset_state()
    dl.apply_mapping_labeling(
        frame, "label", "kepuasan", {"a": "positif", "b": "negatif"},
        fallback_label="netral",
    )
    report = _marker_payload(capsys.readouterr().out, dl.REPORT_MARKER)
    assert report["fallback_label"] == "netral"
    assert report["fallback_count"] == 2
    assert report["dropped_total"] == 0


def test_keyword_weak_label_human_eval_and_no_implicit_default(capsys):
    frame = pd.DataFrame({
        "review": ["bagus sekali", "", "biasa saja", "jelek", "mantap"],
        "human_label": ["positif", "positif", "netral", "negatif", "negatif"],
    })
    dl.reset_state()
    out = dl.apply_keyword_labeling(
        frame,
        "sentiment",
        "review",
        [("positif", r"\b(bagus|mantap)\b"), ("negatif", r"\b(jelek)\b")],
        human_labels="human_label",
    )
    assert out["review"].tolist() == ["bagus sekali", "jelek", "mantap"]
    assert out["sentiment"].tolist() == ["positif", "negatif", "positif"]
    assert "human_label" in dl.excluded_features()
    stdout = capsys.readouterr().out
    report = _marker_payload(stdout, dl.REPORT_MARKER)
    assert report["label_weak"] is True
    assert report["label_source"] == "keyword"
    assert report["empty_text_count"] == 1
    assert report["unmatched_count"] == 1
    assert report["empty_examples"][0]["index"] == 1
    assert report["unmatched_examples"][0]["value"] == "biasa saja"
    assert report["dropped_total"] == 2
    human_eval = report["human_eval"]
    assert human_eval["label_weak"] is True
    assert human_eval["samples"] == 3
    assert 0.0 <= human_eval["accuracy"] <= 1.0
    assert "macro_f1" in human_eval
    assert set(human_eval["per_class"]) == {"positif", "negatif"}
    assert human_eval["confusion_matrix"]["labels"] == ["negatif", "positif"]
    assert human_eval["mismatches"]


def test_lexicon_three_class_requires_explicit_neutral_and_reports_unmatched():
    frame = pd.DataFrame({"review": ["produk bagus", "barang jelek", "biasa saja", "", None]})
    dl.reset_state()
    out = dl.apply_lexicon_labeling(
        frame, "sentiment", "review",
        positive={"bagus"}, negative={"jelek"},
        neutral_label="netral",
    )
    assert out["sentiment"].tolist() == ["positif", "negatif", "netral"]
    assert "review" in out.columns

    dl.reset_state()
    out2 = dl.apply_lexicon_labeling(
        frame, "sentiment", "review",
        positive={"bagus"}, negative={"jelek"},
    )
    assert out2["sentiment"].tolist() == ["positif", "negatif"]


def test_existing_labels_preserved_without_weak_marker():
    frame = pd.DataFrame({"label": ["a", "b", "a", None], "x": [1, 2, 3, 4]})
    dl.reset_state()
    out = dl.apply_existing_labels(frame, "label")
    assert out["label"].tolist() == ["a", "b", "a"]
    assert len(out) == 3


def test_feature_exclusion_invariant_drops_numeric_category_and_predictions_keeps_text():
    frame = pd.DataFrame({
        "score": [1, 2, 3, 4],
        "kepuasan": ["a", "b", "a", "b"],
        "review": ["bagus", "jelek", "bagus", "jelek"],
    })
    dl.reset_state()
    labeled = dl.apply_threshold_labeling(
        frame, "label", "score", 2, ">=", "high", "low",
        drop_source=False, source_kind="numeric",
    )
    labeled = dl.apply_mapping_labeling(
        labeled, "label2", "kepuasan", {"a": "positif", "b": "negatif"},
        drop_source=False, source_kind="category",
    )
    labeled = dl.apply_keyword_labeling(
        labeled, "label3", "review",
        [("positif", r"bagus"), ("negatif", r"jelek")],
    )
    labeled["prediction_label"] = "high"
    labeled["prediction_proba_label"] = 0.9
    enforced = dl.enforce_feature_exclusions(labeled, "label")
    assert "score" not in enforced.columns
    assert "kepuasan" not in enforced.columns
    assert "prediction_label" not in enforced.columns
    assert "prediction_proba_label" not in enforced.columns
    assert "review" in enforced.columns
    assert "label" in enforced.columns


def test_leakage_candidates_include_mental_health_and_overall_impact_not_tfidf():
    frame = pd.read_csv(FIXTURE_STRESS)
    dl.reset_state()
    out = dl.apply_threshold_labeling(
        frame, "Stress_Level", "Perceived_Stress_Score", 27, ">=", "high", "normal",
    )
    candidates = {item["column"] for item in dl.leakage_candidates(out, "Stress_Level")}
    assert {"Mental_Health_Index", "Overall_Impact"}.issubset(candidates)

    tfidf = pd.DataFrame({
        "label": ["a", "a", "b", "b", "a", "b"],
        "tfidf_bagus": [1, 1, 0, 0, 1, 0],
        "count_jelek": [0, 0, 1, 1, 0, 1],
    })
    assert dl.leakage_candidates(tfidf, "label") == []


# --- Kernel path (cmd_run_step -> execute_step_script -> Jupyter) ---

def test_kernel_threshold_labeling_report_and_source_dropped(engine):
    session_id, _ = engine.create_session(FIXTURE_STRESS, "Stress_Level")
    code = "\n".join([
        "target_column = 'Stress_Level'",
        "df = __mlflow_apply_threshold_labeling(",
        "    df, target=target_column, source_column='Perceived_Stress_Score',",
        "    threshold=27, operator='>=', label_true='high', label_false='normal',",
        "    source_kind='numeric')",
    ])
    result = engine.execute_session_step(session_id, code, "Stress_Level", "data_labeling")
    assert result["success"] is True, result.get("stderr")
    assert result["plots"], "grafik distribusi kelas wajib dibuat"
    report = _marker_payload(result["stdout"], dl.REPORT_MARKER)
    assert report["class_counts"] == {"normal": 4226, "high": 228}
    assert report["dropped_total"] == 46
    assert report["dropped_source_nan"] == 46
    assert "Perceived_Stress_Score" not in result["new_profile"]["columns"]
    assert "Perceived_Stress_Score" in report["excluded_features"]
    assert {"Mental_Health_Index", "Overall_Impact"}.issubset(
        {item["column"] for item in report["leakage_candidates"]}
    )

    session_gt, _ = engine.create_session(FIXTURE_STRESS, "Stress_Level")
    code_gt = code.replace("operator='>='", "operator='>'")
    result_gt = engine.execute_session_step(session_gt, code_gt, "Stress_Level", "data_labeling")
    assert result_gt["success"] is True, result_gt.get("stderr")
    report_gt = _marker_payload(result_gt["stdout"], dl.REPORT_MARKER)
    assert report_gt["class_counts"] == {"normal": 4273, "high": 181}
    assert report_gt["dropped_total"] == 46
    assert report_gt["dropped_source_nan"] == 46


def test_kernel_enforces_feature_exclusion_before_training_step(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "labeled.csv",
        pd.DataFrame({
            "score": [1, 2, 3, 4, 5, 6],
            "kepuasan": ["a", "b", "a", "b", "a", "b"],
            "review": ["bagus", "jelek", "bagus", "jelek", "bagus", "jelek"],
        }),
    )
    session_id, _ = engine.create_session(csv_path, "label")
    labeling = "\n".join([
        "target_column = 'label'",
        "df = __mlflow_apply_threshold_labeling(df, target='label', source_column='score',",
        "    threshold=3, operator='>=', label_true='high', label_false='low', drop_source=False)",
        "df = __mlflow_apply_mapping_labeling(df, target='label2', source_column='kepuasan',",
        "    mapping={'a': 'positif', 'b': 'negatif'}, drop_source=False)",
        "df = __mlflow_apply_keyword_labeling(df, target='label3', source_column='review',",
        "    rules=[('positif', r'bagus'), ('negatif', r'jelek')])",
        "df['prediction_label'] = 'high'",
        "df['prediction_proba_label'] = 0.8",
    ])
    result = engine.execute_session_step(session_id, labeling, "label", "data_labeling")
    assert result["success"] is True, result.get("stderr")

    training = "\n".join([
        "import json",
        "print('COLS=' + json.dumps(list(df.columns)))",
    ])
    result = engine.execute_session_step(session_id, training, "label", "training")
    assert result["success"] is True, result.get("stderr")
    cols = json.loads(result["stdout"].split("COLS=", 1)[1].splitlines()[0])
    assert "score" not in cols
    assert "kepuasan" not in cols
    assert "prediction_label" not in cols
    assert "prediction_proba_label" not in cols
    assert "review" in cols
    assert "label" in cols


def test_kernel_already_labeled_keeps_labels_and_drops_predictions(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "already.csv",
        pd.DataFrame({
            "label": ["positif", "negatif", "positif", "negatif", "positif", "negatif"],
            "feature": [1, 2, 3, 4, 5, 6],
        }),
    )
    session_id, _ = engine.create_session(csv_path, "label")
    labeling = "\n".join([
        "target_column = 'label'",
        "df = __mlflow_apply_existing_labels(df, target=target_column)",
        "df['prediction_label'] = 'positif'",
        "df['prediction_proba_label'] = 0.5",
    ])
    result = engine.execute_session_step(session_id, labeling, "label", "data_labeling")
    assert result["success"] is True, result.get("stderr")
    report = _marker_payload(result["stdout"], dl.REPORT_MARKER)
    assert report["label_weak"] is False
    assert report["label_source"] == "existing"
    assert report["class_counts"] == {"positif": 3, "negatif": 3}

    check = "\n".join([
        "import json",
        "print('COLS=' + json.dumps(list(df.columns)))",
        "print('LABELS=' + json.dumps(df[target_column].tolist()))",
    ])
    result = engine.execute_session_step(session_id, check, "label", "training")
    assert result["success"] is True, result.get("stderr")
    cols = json.loads(result["stdout"].split("COLS=", 1)[1].splitlines()[0])
    labels = json.loads(result["stdout"].split("LABELS=", 1)[1].splitlines()[0])
    assert "prediction_label" not in cols
    assert "prediction_proba_label" not in cols
    assert labels == ["positif", "negatif", "positif", "negatif", "positif", "negatif"]


def test_kernel_binary_sentiment_pipeline_weak_label_and_tfidf(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "sentiment.csv",
        pd.DataFrame({
            "review": [
                "produk bagus", "pengiriman lambat", "", "biasa saja",
                "barang rusak", "pelayanan mantap", "sangat bagus", "sangat lambat",
            ],
            "human_label": [
                "positif", "negatif", "positif", "netral",
                "negatif", "positif", "positif", "negatif",
            ],
        }),
    )
    session_id, _ = engine.create_session(csv_path, "sentiment")
    labeling = "\n".join([
        "target_column = 'sentiment'",
        "df = __mlflow_apply_keyword_labeling(df, target=target_column, source_column='review',",
        "    rules=[('positif', r'\\b(bagus|mantap)\\b'), ('negatif', r'\\b(lambat|rusak)\\b')],",
        "    human_labels='human_label')",
    ])
    result = engine.execute_session_step(session_id, labeling, "sentiment", "data_labeling")
    assert result["success"] is True, result.get("stderr")
    report = _marker_payload(result["stdout"], dl.REPORT_MARKER)
    assert report["label_weak"] is True
    assert report["label_source"] == "keyword"
    assert report["empty_text_count"] == 1
    assert report["unmatched_count"] == 1
    assert report["empty_examples"] and report["unmatched_examples"]
    assert report["human_eval"]["macro_f1"] >= 0.0
    assert "review" in result["new_profile"]["columns"]

    split = "\n".join([
        "from sklearn.model_selection import train_test_split",
        "train_idx, test_idx = train_test_split(df.index, test_size=0.34, random_state=42, stratify=df[target_column])",
        "df['split_set'] = 'test'",
        "df.loc[train_idx, 'split_set'] = 'train'",
    ])
    result = engine.execute_session_step(session_id, split, "sentiment", "split_data")
    assert result["success"] is True, result.get("stderr")

    vectorize = "\n".join([
        "from sklearn.feature_extraction.text import TfidfVectorizer",
        "import pandas as pd",
        "is_train = df['split_set'] == 'train'",
        "vectorizer = TfidfVectorizer(max_features=200)",
        "vectorizer.fit(df.loc[is_train, 'review'].fillna(''))",
        "matrix = vectorizer.transform(df['review'].fillna(''))",
        "columns = ['tfidf_' + name for name in vectorizer.get_feature_names_out()]",
        "vectorized = pd.DataFrame(matrix.toarray(), index=df.index, columns=columns)",
        "df = pd.concat([df, vectorized], axis=1)",
    ])
    result = engine.execute_session_step(session_id, vectorize, "sentiment", "text_vectorization")
    assert result["success"] is True, result.get("stderr")

    train = "\n".join([
        "from sklearn.linear_model import LogisticRegression",
        "feature_cols = [c for c in df.columns if c not in (target_column, 'split_set', 'review', 'human_label') and not c.startswith(('prediction_', 'prediction_proba_'))]",
        "X_train = df.loc[df['split_set'] == 'train', feature_cols]",
        "X_test = df.loc[df['split_set'] == 'test', feature_cols]",
        "y_train = df.loc[df['split_set'] == 'train', target_column]",
        "y_test = df.loc[df['split_set'] == 'test', target_column]",
        "model = LogisticRegression(max_iter=1000)",
        "model.fit(X_train, y_train)",
    ])
    result = engine.execute_session_step(session_id, train, "sentiment", "training")
    assert result["success"] is True, result.get("stderr")

    evaluate = "\n".join([
        "from sklearn.metrics import accuracy_score, f1_score, confusion_matrix",
        "y_pred = model.predict(X_test)",
        "df['prediction_' + target_column] = model.predict(df[feature_cols])",
        "accuracy = accuracy_score(y_test, y_pred)",
        "f1 = f1_score(y_test, y_pred, average='weighted', zero_division=0)",
        "print(f'Accuracy: {accuracy:.4f}')",
        "print(f'F1-Score (weighted): {f1:.4f}')",
        "print(confusion_matrix(y_test, y_pred))",
    ])
    result = engine.execute_session_step(session_id, evaluate, "sentiment", "evaluation")
    assert result["success"] is True, result.get("stderr")
    assert "Accuracy:" in result["stdout"]
    assert "F1-Score (weighted):" in result["stdout"]
    profile = result["new_profile"]
    assert any(col.startswith("tfidf_") for col in profile["columns"])
    assert "review" in profile["columns"]


def test_kernel_three_class_lexicon_human_eval(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "sentiment3.csv",
        pd.DataFrame({
            "review": ["produk bagus", "barang jelek", "biasa saja", "pelayanan mantap", "sangat lambat"],
            "human_label": ["positif", "negatif", "netral", "positif", "negatif"],
        }),
    )
    session_id, _ = engine.create_session(csv_path, "sentiment")
    code = "\n".join([
        "target_column = 'sentiment'",
        "df = __mlflow_apply_lexicon_labeling(df, target=target_column, source_column='review',",
        "    positive={'bagus', 'mantap'}, negative={'jelek', 'lambat'},",
        "    neutral_label='netral', human_labels='human_label')",
    ])
    result = engine.execute_session_step(session_id, code, "sentiment", "data_labeling")
    assert result["success"] is True, result.get("stderr")
    report = _marker_payload(result["stdout"], dl.REPORT_MARKER)
    assert set(report["class_counts"]) == {"positif", "negatif", "netral"}
    assert report["label_weak"] is True
    assert report["label_source"] == "lexicon"
    assert report["human_eval"]["confusion_matrix"]["labels"] == ["negatif", "netral", "positif"]
    assert set(report["human_eval"]["per_class"]) == {"positif", "negatif", "netral"}


def test_kernel_tabular_no_text_threshold_to_evaluation(engine, tmp_path):
    csv_path = _write_csv(
        tmp_path,
        "tabular.csv",
        pd.DataFrame({
            "score": [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
            "feature": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        }),
    )
    session_id, _ = engine.create_session(csv_path, "label")
    labeling = "\n".join([
        "target_column = 'label'",
        "df = __mlflow_apply_threshold_labeling(df, target=target_column, source_column='score',",
        "    threshold=55, operator='>=', label_true='high', label_false='low')",
    ])
    result = engine.execute_session_step(session_id, labeling, "label", "data_labeling")
    assert result["success"] is True, result.get("stderr")
    report = _marker_payload(result["stdout"], dl.REPORT_MARKER)
    assert report["empty_text_count"] == 0
    assert report["unmatched_count"] == 0
    assert "score" not in result["new_profile"]["columns"]

    split = "\n".join([
        "from sklearn.model_selection import train_test_split",
        "train_idx, test_idx = train_test_split(df.index, test_size=0.3, random_state=42, stratify=df[target_column])",
        "df['split_set'] = 'test'",
        "df.loc[train_idx, 'split_set'] = 'train'",
    ])
    assert engine.execute_session_step(session_id, split, "label", "split_data")["success"] is True
    train = "\n".join([
        "from sklearn.linear_model import LogisticRegression",
        "feature_cols = [c for c in df.columns if c not in (target_column, 'split_set') and not c.startswith(('prediction_', 'prediction_proba_'))]",
        "X_train = df.loc[df['split_set'] == 'train', feature_cols]",
        "X_test = df.loc[df['split_set'] == 'test', feature_cols]",
        "y_train = df.loc[df['split_set'] == 'train', target_column]",
        "y_test = df.loc[df['split_set'] == 'test', target_column]",
        "model = LogisticRegression(max_iter=1000)",
        "model.fit(X_train, y_train)",
    ])
    result = engine.execute_session_step(session_id, train, "label", "training")
    assert result["success"] is True, result.get("stderr")
    evaluate = "\n".join([
        "from sklearn.metrics import accuracy_score, f1_score",
        "y_pred = model.predict(X_test)",
        "df['prediction_' + target_column] = model.predict(df[feature_cols])",
        "print(f'Accuracy: {accuracy_score(y_test, y_pred):.4f}')",
        "print(f'F1-Score (weighted): {f1_score(y_test, y_pred, average=\"weighted\", zero_division=0):.4f}')",
    ])
    result = engine.execute_session_step(session_id, evaluate, "label", "evaluation")
    assert result["success"] is True, result.get("stderr")
    assert "Accuracy:" in result["stdout"]
    assert "score" not in result["new_profile"]["columns"]
