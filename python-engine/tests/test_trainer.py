import os
import sys
import tempfile
import joblib
import pandas as pd
import numpy as np
import pytest
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from core.trainer import (
    train_model,
    compare_and_train_models,
    generate_quality_warnings,
    generate_standalone_pipeline_code,
    _build_preprocessor,
    _resolve_text_params,
    _split_feature_columns,
    DEFAULT_TEXT_MAX_FEATURES,
    MAX_TEXT_MAX_FEATURES,
)
from core.trainer_utils import fill_nulls_with_empty
from core.trainer_diagnostics import compute_evaluation_metrics
from core.algorithm_registry import get_model_import_info


@pytest.fixture
def sample_classification_csv():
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


def test_train_classification(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
    )
    assert res["model_id"].startswith("model_")
    assert "accuracy" in res["metrics"]
    assert "precision" in res["metrics"]
    assert "recall" in res["metrics"]
    assert "f1" in res["metrics"]
    # Quality gate Rust membaca `f1_macro`; `f1_weighted` hanya pelengkap.
    assert "f1_macro" in res["metrics"]
    assert "precision_macro" in res["metrics"]
    assert "recall_macro" in res["metrics"]
    for key in ("precision_per_class", "recall_per_class", "f1_per_class"):
        assert isinstance(res["metrics"][key], dict)
    assert res["metrics"]["pr_auc"] is not None
    assert "f1_weighted" in res["metrics"]
    assert res["metrics"]["f1_weighted"] == res["metrics"]["f1"]
    assert res["confusion_matrix"] is not None
    assert res["metrics"]["confusion_matrix"] == res["confusion_matrix"]
    assert os.path.exists(res["model_path"])


def test_joblib_artifact_contains_pipeline(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
    )
    artifact = joblib.load(res["model_path"])
    assert "pipeline" in artifact
    assert isinstance(artifact["pipeline"], Pipeline)
    assert "model" in artifact

    # Test inference on raw unseen data including unknown category and NaNs
    new_data = pd.DataFrame({
        "age": [29, np.nan],
        "salary": [55000, 70000],
        "department": ["Engineering", "IT"],  # 'Engineering' is unseen
    })
    preds = artifact["pipeline"].predict(new_data)
    assert len(preds) == 2


def test_scale_sensitive_model_includes_scaler(sample_classification_csv):
    # Logistic Regression is scale sensitive -> should have scaler
    res_lr = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
    )
    art_lr = joblib.load(res_lr["model_path"])
    num_pipe_lr = art_lr["pipeline"].named_steps["preprocessor"].named_transformers_["num"]
    has_scaler_lr = any(isinstance(step, StandardScaler) for _, step in num_pipe_lr.steps)
    assert has_scaler_lr is True

    # Random Forest is not scale sensitive -> should not have scaler
    res_rf = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
    )
    art_rf = joblib.load(res_rf["model_path"])
    num_pipe_rf = art_rf["pipeline"].named_steps["preprocessor"].named_transformers_["num"]
    has_scaler_rf = any(isinstance(step, StandardScaler) for _, step in num_pipe_rf.steps)
    assert has_scaler_rf is False

    # SVC dan MLPClassifier scale sensitive -> wajib punya scaler
    for algorithm in ["SVC", "MLPClassifier"]:
        res = train_model(
            csv_path=sample_classification_csv,
            target_column="target",
            problem_type="classification",
            algorithm=algorithm,
            test_size=0.2,
        )
        artifact = joblib.load(res["model_path"])
        num_pipe = artifact["pipeline"].named_steps["preprocessor"].named_transformers_["num"]
        has_scaler = any(isinstance(step, StandardScaler) for _, step in num_pipe.steps)
        assert has_scaler is True, f"{algorithm} harus memakai scaler"


def test_invalid_algorithm(sample_classification_csv):
    with pytest.raises(ValueError, match="Unsupported algorithm"):
        train_model(
            csv_path=sample_classification_csv,
            target_column="target",
            problem_type="classification",
            algorithm="NonExistentModel",
        )


def test_non_classification_problem_type_is_rejected(sample_classification_csv):
    for problem_type in ("regression", "clustering", "anomaly_detection", "time_series"):
        with pytest.raises(ValueError, match="Hanya tugas klasifikasi"):
            train_model(
                csv_path=sample_classification_csv,
                target_column="target",
                problem_type=problem_type,
                algorithm="RandomForestClassifier",
            )


def test_invalid_target(sample_classification_csv):
    with pytest.raises(ValueError, match="Target column 'non_existent' not found"):
        train_model(
            csv_path=sample_classification_csv,
            target_column="non_existent",
            problem_type="classification",
            algorithm="RandomForestClassifier",
        )


def test_compare_and_train_models_classification(sample_classification_csv):
    res = compare_and_train_models(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        test_size=0.2,
        cv_folds=3,
    )
    assert res["success"] is True
    assert "model_comparison" in res
    assert len(res["model_comparison"]) == 5
    assert res["best_algorithm"] in [
        "XGBoost",
        "Random Forest",
        "Logistic Regression",
        "Support Vector Machine (SVM)",
        "Neural Network (MLP Classifier)",
    ]
    assert "cv_best_score" in res["metrics"]
    assert "accuracy" in res["metrics"]
    assert os.path.exists(res["model_path"])

    artifact = joblib.load(res["model_path"])
    assert "model_comparison" in artifact
    assert "pipeline" in artifact


def test_compare_and_train_models_rejects_unknown_candidate(sample_classification_csv):
    with pytest.raises(ValueError, match="Unsupported algorithm"):
        compare_and_train_models(
            csv_path=sample_classification_csv,
            target_column="target",
            problem_type="classification",
            candidate_algorithms=["NonExistentModel", "RandomForestClassifier", "LogisticRegression"],
            test_size=0.2,
            cv_folds=3,
        )


def test_compare_and_train_models_small_dataset():
    df = pd.DataFrame({
        "feature_1": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
        "feature_2": [10.0, 20.0, 15.0, 25.0, 30.0, 35.0],
        "target": [0, 1, 0, 1, 0, 1],
    })
    with tempfile.NamedTemporaryFile(suffix=".csv", mode="w", delete=False, encoding="utf-8") as f:
        df.to_csv(f.name, index=False)
        temp_path = f.name

    try:
        res = compare_and_train_models(
            csv_path=temp_path,
            target_column="target",
            problem_type="classification",
            candidate_algorithms=["LogisticRegression", "RandomForestClassifier"],
            test_size=0.2,
            cv_folds=5,
        )
        assert res["success"] is True
        assert len(res["model_comparison"]) == 2
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


def test_compare_and_train_models_all_candidates_unknown_rejected(sample_classification_csv):
    with pytest.raises(ValueError, match="Unsupported algorithm"):
        compare_and_train_models(
            csv_path=sample_classification_csv,
            target_column="target",
            problem_type="classification",
            candidate_algorithms=["FakeModel1", "FakeModel2"],
            test_size=0.2,
        )


def test_training_applies_explicit_hyperparameters(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        hyperparams={"n_estimators": 7},
    )
    artifact = joblib.load(res["model_path"])
    assert artifact["raw_model"].n_estimators == 7
    assert "tuning_mode" not in res
    assert "best_hyperparameters" not in res


def test_feature_importance_tree_model(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
    )
    assert res["success"] is True
    assert "importances" in res
    assert isinstance(res["importances"], list)
    assert len(res["importances"]) > 0
    assert len(res["feature_names"]) == len(res["importances"])
    artifact = joblib.load(res["model_path"])
    assert "importances" in artifact
    assert len(artifact["importances"]) > 0


def test_feature_importance_linear_model(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
    )
    assert res["success"] is True
    assert "importances" in res
    assert isinstance(res["importances"], list)
    assert len(res["importances"]) > 0
    assert len(res["feature_names"]) == len(res["importances"])
    assert any(v < 0 for v in res["importances"]) or all(isinstance(v, float) for v in res["importances"])


def test_feature_importance_svm_permutation(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="SVC",
        test_size=0.2,
    )
    assert res["success"] is True
    assert "importances" in res
    assert isinstance(res["importances"], list)
    assert len(res["importances"]) > 0
    assert len(res["feature_names"]) == len(res["importances"])


def test_feature_importance_multi_model_comparison(sample_classification_csv):
    res = compare_and_train_models(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        candidate_algorithms=["LogisticRegression", "RandomForestClassifier"],
        test_size=0.2,
        cv_folds=3,
    )
    assert res["success"] is True
    assert "importances" in res
    assert isinstance(res["importances"], list)
    assert len(res["importances"]) > 0
    assert len(res["feature_names"]) == len(res["importances"])


def test_feature_names_ohe_clean(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
    )
    assert res["success"] is True
    for name in res["feature_names"]:
        assert "num__" not in name
        assert "cat__" not in name
        assert "__" not in name or "_" in name.replace("__", "")  # no sklearn prefix leak


def test_quality_warnings_overfitting():
    X = pd.DataFrame({"a": range(10)})
    y = np.array([0, 1, 0, 1, 0, 1, 0, 1, 0, 1])
    y_test = np.array([0, 1])
    metrics = {"accuracy": 0.60}
    warnings = generate_quality_warnings(X, y, y_test, metrics, cv_score=0.95)
    types = [w["type"] for w in warnings]
    assert "overfitting" in types


def test_quality_warnings_no_overfitting():
    X = pd.DataFrame({"a": range(10)})
    y = np.array([0, 1, 0, 1, 0, 1, 0, 1, 0, 1])
    y_test = np.array([0, 1])
    metrics = {"accuracy": 0.90}
    warnings = generate_quality_warnings(X, y, y_test, metrics, cv_score=0.92)
    types = [w["type"] for w in warnings]
    assert "overfitting" not in types


def test_quality_warnings_class_imbalance():
    X = pd.DataFrame({"a": range(100)})
    y = np.array([0]*100)
    y_test = np.array([0]*90 + [1]*10)
    metrics = {"accuracy": 0.90}
    warnings = generate_quality_warnings(X, y, y_test, metrics)
    types = [w["type"] for w in warnings]
    assert "class_imbalance" in types

def test_quality_warnings_imbalance_when_majority_reaches_ninety_percent():
    X = pd.DataFrame({"a": range(20)})
    y = np.array([0]*18 + [1]*2)
    metrics = {"f1_macro": 0.5}
    at_threshold = generate_quality_warnings(X, y, y, metrics)
    assert "class_imbalance" in [w["type"] for w in at_threshold]

    below_threshold = generate_quality_warnings(
        X, np.array([0]*17 + [1]*3), np.array([0]*17 + [1]*3), metrics,
    )
    assert "class_imbalance" not in [w["type"] for w in below_threshold]

def test_compute_evaluation_metrics_binary_full_contract():
    X_train = pd.DataFrame({"x": [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]})
    y_train = np.array([0, 0, 0, 1, 1, 1])
    X_test = pd.DataFrame({"x": [0.1, 0.3, 0.5, 0.7, 0.9, 1.1]})
    y_test = np.array([0, 0, 1, 1, 1, 1])
    pipeline = Pipeline([("model", LogisticRegression())])
    pipeline.fit(X_train, y_train)
    preds = pipeline.predict(X_test)

    metrics, cm, roc_auc = compute_evaluation_metrics(pipeline, X_test, y_test, preds)

    for key in ("f1_macro", "precision_macro", "recall_macro", "accuracy", "f1_weighted", "precision", "recall", "f1"):
        assert 0.0 <= metrics[key] <= 1.0
    for key in ("precision_per_class", "recall_per_class", "f1_per_class"):
        assert set(metrics[key]) == {"0", "1"}
    assert 0.0 <= metrics["pr_auc"] <= 1.0
    assert metrics["confusion_matrix"] == cm
    assert roc_auc is None or 0.0 <= roc_auc <= 1.0

def test_compute_evaluation_metrics_multiclass_full_contract():
    X = pd.DataFrame({"x": [0.0, 0.1, 1.0, 1.1, 2.0, 2.1, 3.0, 3.1, 4.0, 4.1, 5.0, 5.1]})
    y = np.array([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2])
    pipeline = Pipeline([("model", LogisticRegression(max_iter=1000))])
    test_idx = [3, 7, 11]
    train_idx = [i for i in range(len(X)) if i not in test_idx]
    pipeline.fit(X.iloc[train_idx], y[train_idx])
    X_test, y_test = X.iloc[test_idx], y[test_idx]
    preds = pipeline.predict(X_test)

    metrics, cm, _ = compute_evaluation_metrics(pipeline, X_test, y_test, preds)

    for key in ("f1_macro", "precision_macro", "recall_macro"):
        assert 0.0 <= metrics[key] <= 1.0
    for key in ("precision_per_class", "recall_per_class", "f1_per_class"):
        assert {"0", "1", "2"} <= set(metrics[key])
    assert isinstance(metrics["pr_auc"], dict)
    assert {"0", "1", "2", "macro", "weighted"} <= set(metrics["pr_auc"])
    assert metrics["confusion_matrix"] == cm


def test_quality_warnings_leakage_risk():
    rng = np.random.RandomState(42)
    y = rng.uniform(0, 100, size=50)
    X = pd.DataFrame({"leaky": y * 1.0001 + 0.0001, "normal": rng.randn(50)})
    y_test = y[:10]
    metrics = {"r2": 0.99, "mae": 0.01}
    warnings = generate_quality_warnings(X, y, y_test, metrics)
    types = [w["type"] for w in warnings]
    assert "leakage_risk" in types


def test_quality_warnings_in_train_model_response(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
    )
    assert "warnings" in res
    assert isinstance(res["warnings"], list)


def test_quality_warnings_in_compare_response(sample_classification_csv):
    res = compare_and_train_models(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        candidate_algorithms=["LogisticRegression", "RandomForestClassifier"],
        test_size=0.2,
        cv_folds=3,
    )
    assert "warnings" in res
    assert isinstance(res["warnings"], list)
    assert all(item["cv_metric"] == "f1_macro" for item in res["model_comparison"])


def test_get_model_import_info():
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.linear_model import LogisticRegression
    mod, name = get_model_import_info(RandomForestClassifier)
    assert mod == "sklearn.ensemble"
    assert name == "RandomForestClassifier"

    mod, name = get_model_import_info(LogisticRegression())
    assert mod == "sklearn.linear_model"
    assert name == "LogisticRegression"


def test_export_script_in_train_model_response(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
    )
    assert "export_script" in res
    assert isinstance(res["export_script"], str)
    assert len(res["export_script"]) > 100
    assert "def run_pipeline" in res["export_script"]
    assert "RandomForestClassifier" in res["export_script"]
    assert "ColumnTransformer" in res["export_script"]
    # Tidak ada kolom teks: helper fill-null tidak boleh ikut diekspor.
    assert "def _fill_nulls_with_empty" not in res["export_script"]
    # Check it compiles as valid Python
    compile(res["export_script"], "<string>", "exec")


def test_export_script_in_compare_response(sample_classification_csv):
    res = compare_and_train_models(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        candidate_algorithms=["LogisticRegression", "RandomForestClassifier"],
        test_size=0.2,
        cv_folds=3,
    )
    assert "export_script" in res
    assert isinstance(res["export_script"], str)
    assert len(res["export_script"]) > 100
    assert "def run_pipeline" in res["export_script"]
    compile(res["export_script"], "<string>", "exec")


def test_export_script_actual_subprocess_run(sample_classification_csv):
    import subprocess
    import sys

    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
    )
    script_content = res["export_script"]
    assert script_content is not None

    # Replace "dataset.csv" with actual temporary CSV path (safe escaped)
    escaped_csv = sample_classification_csv.replace("\\", "/")
    script_content = script_content.replace('csv_path: str = "dataset.csv"', f'csv_path: str = "{escaped_csv}"')

    with tempfile.NamedTemporaryFile(suffix=".py", mode="w", delete=False, encoding="utf-8") as f:
        f.write(script_content)
        script_file = f.name

    try:
        sub_res = subprocess.run([sys.executable, script_file], capture_output=True, text=True, timeout=30)
        assert sub_res.returncode == 0, f"Script failed: {sub_res.stderr}"
        assert "Accuracy" in sub_res.stdout
        assert "Pipeline disimpan" in sub_res.stdout
    finally:
        if os.path.exists(script_file):
            os.remove(script_file)
        if os.path.exists("trained_pipeline.joblib"):
            os.remove("trained_pipeline.joblib")


# ── TICK-946: cabang teks (TF-IDF) di trainer & ekspor ─────────────────────

REVIEW_ROWS = [
    ("Produk ini sangat bagus dan awet sekali", 5, "Elektronik", 1),
    ("Kualitas barang biasa saja tidak istimewa", 3, "Elektronik", 0),
    ("Pengiriman cepat paket datang dengan aman", 4, "Logistik", 1),
    ("Barang rusak saat diterima sangat kecewa", 1, "Elektronik", 0),
    ("Pelayanan toko ramah dan sangat membantu", 5, "Layanan", 1),
    ("Harga terlalu mahal untuk kualitas begini", 2, "Elektronik", 0),
    ("Sangat puas belanja di toko ini", 5, "Layanan", 1),
    ("Pengemasan kurang rapi tetapi barang selamat", 3, "Logistik", 0),
    ("Barang bagus pengiriman cepat dan aman", 5, "Logistik", 1),
    ("Produk cacat dan penjual tidak responsif", 1, "Elektronik", 0),
    ("Kualitas bagus harga terjangkau sekali", 5, "Elektronik", 1),
    ("Pesanan datang terlambat dan kemasan rusak", 2, "Logistik", 0),
    ("Barang sesuai deskripsi dan sangat bagus", 5, "Elektronik", 1),
    ("Toko tidak mengirim barang sampai sekarang", 1, "Layanan", 0),
    ("Pelayanan cepat dan ramah sekali", 4, "Layanan", 1),
    ("Uang kembali lambat dan proses rumit", 2, "Layanan", 0),
    ("Kualitas produk bagus dan tahan lama", 5, "Elektronik", 1),
    ("Barang lecet dan tidak sesuai foto", 2, "Elektronik", 0),
    ("Pengiriman aman dan kurir sangat sopan", 4, "Logistik", 1),
    ("Produk gagal dan garansi tidak berlaku", 2, "Elektronik", 0),
]


@pytest.fixture
def review_dataset_csv():
    df = pd.DataFrame(
        REVIEW_ROWS, columns=["review", "rating", "kategori", "sentimen"]
    )
    with tempfile.NamedTemporaryFile(suffix=".csv", mode="w", delete=False, encoding="utf-8") as f:
        df.to_csv(f.name, index=False)
        temp_path = f.name

    yield temp_path

    if os.path.exists(temp_path):
        os.remove(temp_path)


def _preprocessor_transformers(model_path):
    artifact = joblib.load(model_path)
    preprocessor = artifact["pipeline"].named_steps["preprocessor"]
    return preprocessor, list(preprocessor.transformers)


def _tfidf_columns(preprocessor):
    fitted = getattr(preprocessor, "named_transformers_", {})
    return [
        (name, transformer)
        for name, transformer in fitted.items()
        if isinstance(transformer, TfidfVectorizer)
    ]


def test_split_feature_columns_uses_profile_detection(review_dataset_csv):
    df = pd.read_csv(review_dataset_csv)
    X = df.drop(columns=["sentimen"])
    numeric_cols, text_cols, categorical_cols = _split_feature_columns(X)
    assert "rating" in numeric_cols
    assert "review" in text_cols
    assert categorical_cols == ["kategori"]

    numeric_cols, text_cols, categorical_cols = _split_feature_columns(X, ["review"])
    assert "review" in text_cols
    assert "kategori" not in text_cols


def test_text_column_uses_tfidf_not_onehot(review_dataset_csv):
    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        text_columns=["review"],
    )
    assert res["success"] is True

    preprocessor, transformers = _preprocessor_transformers(res["model_path"])
    tfidf_names = [name for name, _ in _tfidf_columns(preprocessor)]
    assert tfidf_names == ["text_review"]

    for name, transformer, columns in transformers:
        if "review" in list(columns):
            assert isinstance(transformer, TfidfVectorizer)
            assert "text" in name

    cat_transformers = [t for n, t, c in transformers if "kategori" in list(c)]
    assert len(cat_transformers) == 1
    cat_steps = [step for _, step in cat_transformers[0].steps]
    assert any(isinstance(step, OneHotEncoder) for step in cat_steps)


def test_tfidf_fits_only_on_train_rows():
    train = pd.DataFrame({"review": ["produk bagus sekali", "barang bagus tahan lama", "harga cukup mahal"]})
    unseen = pd.DataFrame({"review": ["tokenuniktidakmungkin muncul disini"]})
    preprocessor = _build_preprocessor(
        [], [], LogisticRegression, text_cols=["review"], text_params={"max_features": 100}
    )
    preprocessor.fit(train, np.array([1, 1, 0]))
    vectorizer = _tfidf_columns(preprocessor)[0][1]
    assert "bagus" in vectorizer.vocabulary_
    assert "tokenuniktidakmungkin" not in vectorizer.vocabulary_

    # Transform pada data uji tidak menambah kosakata baru.
    vocab_size = len(vectorizer.vocabulary_)
    preprocessor.transform(unseen)
    assert len(vectorizer.vocabulary_) == vocab_size


def test_quality_warnings_cover_empty_text_small_classes_and_feature_limit():
    X = pd.DataFrame({
        "review": ["bagus sekali", "", np.nan, "cukup oke", "jelek"],
        "x": [1, 2, 3, 4, 5],
    })
    y = np.array([0, 0, 0, 0, 1])
    y_test = np.array([0, 0, 0, 1])

    warnings = generate_quality_warnings(
        X=X, y=y, y_test=y_test, metrics={}, text_cols=["review"], text_feature_count=6000,
    )
    types = {warning["type"] for warning in warnings}
    assert {"small_class", "empty_text", "text_feature_limit"} <= types
    empty_text = next(warning for warning in warnings if warning["type"] == "empty_text")
    assert "review" in empty_text["message"]

    clean = generate_quality_warnings(
        X=pd.DataFrame({"x": [1, 2, 3, 4]}),
        y=np.array([0, 0, 1, 1]),
        y_test=np.array([0, 0, 1, 1]),
        metrics={},
    )
    assert clean == []


def test_train_text_pipeline_reports_f1_and_text_warnings(review_dataset_csv):
    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm="LogisticRegression",
        text_columns=["review"],
        text_params={"max_features": 50},
    )
    assert res["metrics"]["f1_weighted"] == res["metrics"]["f1"]
    assert 0.0 <= res["metrics"]["f1_weighted"] <= 1.0
    assert res["confusion_matrix"] is not None


def test_fill_nulls_with_empty_is_categorical_safe():
    series = pd.Series(pd.Categorical(["bagus", None, "kurang"]))

    filled = fill_nulls_with_empty(series)

    assert filled.tolist() == ["bagus", "", "kurang"]
    assert isinstance(filled.dtype, pd.CategoricalDtype)
    assert "" in filled.cat.categories


def test_fill_nulls_with_empty_accepts_existing_empty_category():
    series = pd.Series(pd.Categorical(["bagus", None, ""]))

    filled = fill_nulls_with_empty(series)

    assert filled.tolist() == ["bagus", "", ""]
    assert list(filled.cat.categories) == ["", "bagus"]


def test_fill_nulls_with_empty_handles_object_series():
    series = pd.Series(["bagus", None, np.nan], dtype=object)

    filled = fill_nulls_with_empty(series)

    assert filled.tolist() == ["bagus", "", ""]
    assert not isinstance(filled.dtype, pd.CategoricalDtype)


def _categorical_text_frame(csv_path):
    frame = pd.read_csv(csv_path)
    frame["notes"] = pd.Categorical(
        ["bagus", None, "kurang", None, "bagus", None, "kurang", None, "bagus", None]
    )
    return frame


def test_train_model_handles_categorical_text_column(sample_classification_csv, monkeypatch):
    frame = _categorical_text_frame(sample_classification_csv)
    monkeypatch.setattr("core.trainer.read_csv_robust", lambda _path: frame.copy())

    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        text_columns=["notes"],
    )

    assert res["success"] is True
    assert "accuracy" in res["metrics"]


def test_compare_and_train_models_handles_categorical_text_column(review_dataset_csv, monkeypatch):
    frame = pd.read_csv(review_dataset_csv)
    frame["platform"] = pd.Categorical(["ios", None, "android", None] * 5)
    monkeypatch.setattr("core.trainer_cv.read_csv_robust", lambda _path: frame.copy())

    res = compare_and_train_models(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        candidate_algorithms=["LogisticRegression"],
        test_size=0.2,
        cv_folds=3,
        text_columns=["platform"],
    )

    assert res["success"] is True
    assert res["export_script"]


def test_text_max_features_default_and_override(review_dataset_csv):
    params = _resolve_text_params(None)
    assert params["max_features"] == DEFAULT_TEXT_MAX_FEATURES == 2000
    assert params["ngram_range"] == (1, 1)
    assert params["min_df"] == 1
    assert params["lowercase"] is True
    assert params["stop_words"] is None

    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        text_columns=["review"],
        text_params={"max_features": 50, "ngram_min": 1, "ngram_max": 2, "min_df": 1},
    )
    vectorizer = _tfidf_columns(_preprocessor_transformers(res["model_path"])[0])[0][1]
    assert vectorizer.max_features == 50
    assert vectorizer.ngram_range == (1, 2)
    assert len(vectorizer.vocabulary_) <= 50


@pytest.mark.parametrize("invalid", [0, -5, MAX_TEXT_MAX_FEATURES + 1])
def test_text_max_features_invalid_rejected(review_dataset_csv, invalid):
    with pytest.raises(ValueError, match="max_features"):
        train_model(
            csv_path=review_dataset_csv,
            target_column="sentimen",
            problem_type="classification",
            algorithm="LogisticRegression",
            text_columns=["review"],
            text_params={"max_features": invalid},
        )


def test_text_invalid_params_rejected():
    with pytest.raises(ValueError):
        _resolve_text_params({"ngram_min": 3, "ngram_max": 1})
    with pytest.raises(ValueError):
        _resolve_text_params({"ngram_max": 4})
    with pytest.raises(ValueError):
        _resolve_text_params({"min_df": 0})
    with pytest.raises(ValueError):
        _resolve_text_params({"lowercase": "yes"})
    with pytest.raises(ValueError):
        _resolve_text_params({"stop_words": "french"})


def test_text_indonesian_stopwords_uses_stopwordsiso(review_dataset_csv):
    resolved = _resolve_text_params({"stop_words": "indonesian"})
    assert isinstance(resolved["stop_words"], list)
    assert "yang" in resolved["stop_words"]

    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        text_columns=["review"],
        text_params={"stop_words": "indonesian"},
    )
    assert res["success"] is True
    vectorizer = _tfidf_columns(_preprocessor_transformers(res["model_path"])[0])[0][1]
    assert "yang" not in vectorizer.vocabulary_
    assert "dan" not in vectorizer.vocabulary_
    assert "bagus" in vectorizer.vocabulary_


def test_text_indonesian_stopwords_without_package_raises_clear_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "stopwordsiso", None)
    with pytest.raises(ValueError, match="stopwordsiso"):
        _resolve_text_params({"stop_words": "indonesian"})


@pytest.mark.parametrize("algorithm", ["LogisticRegression", "RandomForestClassifier", "SVC"])
def test_text_training_sparse_and_dense_models(review_dataset_csv, algorithm):
    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm=algorithm,
        test_size=0.2,
        text_columns=["review"],
        text_params={"max_features": 100},
    )
    assert res["success"] is True
    assert "accuracy" in res["metrics"]
    assert len(res["feature_names"]) == len(res["importances"])


def test_text_feature_names_clean(review_dataset_csv):
    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        text_columns=["review"],
    )
    names = res["feature_names"]
    assert names
    assert any("bagus" in name for name in names)
    for name in names:
        assert not name.startswith("text__")
        assert "text_review__" not in name


def test_text_compare_and_train_models(review_dataset_csv):
    res = compare_and_train_models(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        candidate_algorithms=["LogisticRegression", "RandomForestClassifier"],
        test_size=0.2,
        cv_folds=3,
        text_columns=["review"],
        text_params={"max_features": 100},
    )
    assert res["success"] is True
    assert res["export_script"]
    vectorizers = _tfidf_columns(_preprocessor_transformers(res["model_path"])[0])
    assert vectorizers


def test_standalone_export_text_branch(review_dataset_csv):
    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        text_columns=["review"],
    )
    script = res["export_script"]
    assert "TfidfVectorizer" in script
    assert "text_review" in script
    assert "def _fill_nulls_with_empty(series):" in script
    assert "X[col] = _fill_nulls_with_empty(X[col])" in script
    assert 'X[col] = X[col].fillna("")' not in script
    # Kolom teks tidak boleh ikut daftar kategorikal di skrip.
    categorical_line = [line for line in script.splitlines() if line.strip().startswith("categorical_cols =")]
    assert len(categorical_line) == 1
    assert "review" not in categorical_line[0]

    compile(script, "<string>", "exec")


def test_standalone_export_text_helper_is_categorical_safe(review_dataset_csv):
    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        text_columns=["review"],
    )

    namespace = {"__name__": "exported_pipeline"}
    exec(res["export_script"], namespace)
    helper = namespace["_fill_nulls_with_empty"]

    filled = helper(pd.Series(pd.Categorical(["bagus", None, "kurang"])))
    assert filled.tolist() == ["bagus", "", "kurang"]

    # Kategori sudah berisi "": jangan tambah kategori duplikat.
    already_empty = pd.Series(pd.Categorical(["bagus", None, ""]))
    filled_existing = helper(already_empty)
    assert filled_existing.tolist() == ["bagus", "", ""]
    assert list(filled_existing.cat.categories) == ["", "bagus"]

    # Kolom non-kategorikal tetap aman.
    object_series = pd.Series(["bagus", None, np.nan], dtype=object)
    assert helper(object_series).tolist() == ["bagus", "", ""]


def test_standalone_export_text_branch_runs(review_dataset_csv):
    import subprocess
    import sys

    res = train_model(
        csv_path=review_dataset_csv,
        target_column="sentimen",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        text_columns=["review"],
    )
    escaped_csv = review_dataset_csv.replace("\\", "/")
    script_content = res["export_script"].replace(
        'csv_path: str = "dataset.csv"', f'csv_path: str = "{escaped_csv}"'
    )

    with tempfile.NamedTemporaryFile(suffix=".py", mode="w", delete=False, encoding="utf-8") as f:
        f.write(script_content)
        script_file = f.name

    try:
        sub_res = subprocess.run(
            [sys.executable, script_file], capture_output=True, text=True, timeout=60
        )
        assert sub_res.returncode == 0, f"Script failed: {sub_res.stderr}"
        assert "Accuracy" in sub_res.stdout
    finally:
        if os.path.exists(script_file):
            os.remove(script_file)
        if os.path.exists("trained_pipeline.joblib"):
            os.remove("trained_pipeline.joblib")


