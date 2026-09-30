import os
import tempfile
import joblib
import pandas as pd
import numpy as np
import pytest
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from core.trainer import train_model, compare_and_train_models, generate_quality_warnings, generate_standalone_pipeline_code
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


@pytest.fixture
def sample_regression_csv():
    df = pd.DataFrame({
        "feature_1": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0],
        "feature_2": [10.0, 20.0, 15.0, 25.0, 30.0, 35.0, 40.0, 45.0, 50.0, 55.0],
        "target": [2.5, 4.5, 6.1, 8.2, 10.5, 12.1, 14.3, 16.0, 18.2, 20.1],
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
    assert res["confusion_matrix"] is not None
    assert os.path.exists(res["model_path"])


def test_train_regression(sample_regression_csv):
    res = train_model(
        csv_path=sample_regression_csv,
        target_column="target",
        problem_type="regression",
        algorithm="LinearRegression",
        test_size=0.2,
    )
    assert res["model_id"].startswith("model_")
    assert "r2" in res["metrics"]
    assert "mae" in res["metrics"]
    assert "mse" in res["metrics"]
    assert "rmse" in res["metrics"]
    assert res["confusion_matrix"] is None
    assert os.path.exists(res["model_path"])


def test_train_regression_with_categorical_features():
    df = pd.DataFrame({
        "gender": ["female", "male", "female", "male", "female", "male", "female", "male", "female", "male"],
        "race_ethnicity": ["group B", "group C", "group B", "group A", "group C", "group B", "group E", "group D", "group B", "group C"],
        "parental_level_of_education": ["bachelor's degree", "some college", "master's degree", "associate's degree", "some college", "associate's degree", "some college", "some high school", "high school", "high school"],
        "math_score": [72, 69, 90, 47, 76, 71, 88, 40, 64, 38],
        "reading_score": [72, 90, 95, 57, 78, 83, 95, 43, 64, 60],
        "writing_score": [74, 88, 93, 44, 75, 78, 92, 39, 67, 50],
    })
    with tempfile.NamedTemporaryFile(suffix=".csv", mode="w", delete=False, encoding="utf-8") as f:
        df.to_csv(f.name, index=False)
        temp_path = f.name

    try:
        res = train_model(
            csv_path=temp_path,
            target_column="math_score",
            problem_type="regression",
            algorithm="random_forest",
            test_size=0.2,
        )
        assert res["model_id"].startswith("model_")
        assert "r2" in res["metrics"]
        assert "mae" in res["metrics"]
        assert os.path.exists(res["model_path"])
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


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


def test_invalid_algorithm(sample_classification_csv):
    with pytest.raises(ValueError, match="Unsupported algorithm"):
        train_model(
            csv_path=sample_classification_csv,
            target_column="target",
            problem_type="classification",
            algorithm="NonExistentModel",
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
    assert len(res["model_comparison"]) == 3
    assert res["best_algorithm"] in ["Logistic Regression", "Random Forest Classifier", "Gradient Boosting Classifier"]
    assert "cv_best_score" in res["metrics"]
    assert "accuracy" in res["metrics"]
    assert os.path.exists(res["model_path"])

    artifact = joblib.load(res["model_path"])
    assert "model_comparison" in artifact
    assert "pipeline" in artifact


def test_compare_and_train_models_regression(sample_regression_csv):
    res = compare_and_train_models(
        csv_path=sample_regression_csv,
        target_column="target",
        problem_type="regression",
        candidate_algorithms=["Ridge", "Random Forest Regressor"],
        test_size=0.2,
        cv_folds=3,
    )
    assert res["success"] is True
    assert len(res["model_comparison"]) == 2
    assert "r2" in res["metrics"]
    assert "cv_best_score" in res["metrics"]


def test_compare_and_train_models_candidate_error_recovery(sample_classification_csv):
    res = compare_and_train_models(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        candidate_algorithms=["NonExistentModel", "RandomForestClassifier", "LogisticRegression"],
        test_size=0.2,
        cv_folds=3,
    )
    assert res["success"] is True
    assert len(res["model_comparison"]) == 3
    failed_entries = [r for r in res["model_comparison"] if r["status"] == "failed"]
    assert len(failed_entries) == 1
    assert failed_entries[0]["algorithm"] == "NonExistentModel"
    assert res["best_algorithm"] in ["RandomForestClassifier", "LogisticRegression"]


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


def test_compare_and_train_models_all_candidates_fail(sample_classification_csv):
    with pytest.raises(ValueError, match="Seluruh kandidat algoritma gagal"):
        compare_and_train_models(
            csv_path=sample_classification_csv,
            target_column="target",
            problem_type="classification",
            candidate_algorithms=["FakeModel1", "FakeModel2"],
            test_size=0.2,
        )


def test_hyperparameter_tuning_single_model_balanced(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
        cv_folds=3,
        tuning_mode="balanced",
    )
    assert res["success"] is True
    assert res["tuning_mode"] == "balanced"
    assert isinstance(res["best_hyperparameters"], dict)
    assert len(res["best_hyperparameters"]) > 0
    assert os.path.exists(res["model_path"])
    artifact = joblib.load(res["model_path"])
    assert "best_hyperparameters" in artifact
    assert artifact["tuning_mode"] == "balanced"


def test_hyperparameter_tuning_single_model_quick(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
        tuning_mode="quick",
    )
    assert res["success"] is True
    assert res["tuning_mode"] == "quick"
    assert res["best_hyperparameters"] == {}


def test_hyperparameter_tuning_multi_model_thorough(sample_regression_csv):
    res = compare_and_train_models(
        csv_path=sample_regression_csv,
        target_column="target",
        problem_type="regression",
        candidate_algorithms=["Ridge", "Random Forest Regressor"],
        test_size=0.2,
        cv_folds=3,
        tuning_mode="thorough",
    )
    assert res["success"] is True
    assert res["tuning_mode"] == "thorough"
    assert isinstance(res["best_hyperparameters"], dict)
    artifact = joblib.load(res["model_path"])
    assert "best_hyperparameters" in artifact
    assert artifact["tuning_mode"] == "thorough"


def test_hyperparameter_tuning_unsupported_model_fallback(sample_regression_csv):
    res = train_model(
        csv_path=sample_regression_csv,
        target_column="target",
        problem_type="regression",
        algorithm="LinearRegression",
        test_size=0.2,
        tuning_mode="balanced",
    )
    assert res["success"] is True
    assert res["best_hyperparameters"] == {}


def test_feature_importance_tree_model(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
        tuning_mode="quick",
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
        tuning_mode="quick",
    )
    assert res["success"] is True
    assert "importances" in res
    assert isinstance(res["importances"], list)
    assert len(res["importances"]) > 0
    assert len(res["feature_names"]) == len(res["importances"])
    assert any(v < 0 for v in res["importances"]) or all(isinstance(v, float) for v in res["importances"])


def test_feature_importance_knn_permutation(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="KNeighborsClassifier",
        test_size=0.2,
        tuning_mode="quick",
    )
    assert res["success"] is True
    assert "importances" in res
    assert isinstance(res["importances"], list)
    assert len(res["importances"]) > 0
    assert len(res["feature_names"]) == len(res["importances"])


def test_feature_importance_multi_model_comparison(sample_regression_csv):
    res = compare_and_train_models(
        csv_path=sample_regression_csv,
        target_column="target",
        problem_type="regression",
        candidate_algorithms=["Ridge", "Random Forest Regressor"],
        test_size=0.2,
        cv_folds=3,
        tuning_mode="quick",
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
        tuning_mode="quick",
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
    warnings = generate_quality_warnings("classification", X, y, y_test, metrics, cv_score=0.95)
    types = [w["type"] for w in warnings]
    assert "overfitting" in types


def test_quality_warnings_no_overfitting():
    X = pd.DataFrame({"a": range(10)})
    y = np.array([0, 1, 0, 1, 0, 1, 0, 1, 0, 1])
    y_test = np.array([0, 1])
    metrics = {"accuracy": 0.90}
    warnings = generate_quality_warnings("classification", X, y, y_test, metrics, cv_score=0.92)
    types = [w["type"] for w in warnings]
    assert "overfitting" not in types


def test_quality_warnings_low_r2():
    X = pd.DataFrame({"a": range(20)})
    y = np.arange(20, dtype=float)
    y_test = np.arange(4, dtype=float)
    metrics = {"r2": 0.15, "mae": 1.0}
    warnings = generate_quality_warnings("regression", X, y, y_test, metrics)
    types = [w["type"] for w in warnings]
    assert "low_r2" in types


def test_quality_warnings_high_mae():
    X = pd.DataFrame({"a": range(20)})
    y = np.arange(20, dtype=float)
    y_test = np.array([0.0, 10.0])
    metrics = {"r2": 0.80, "mae": 5.0}
    warnings = generate_quality_warnings("regression", X, y, y_test, metrics)
    types = [w["type"] for w in warnings]
    assert "high_error" in types


def test_quality_warnings_class_imbalance():
    X = pd.DataFrame({"a": range(100)})
    y = np.array([0]*100)
    y_test = np.array([0]*90 + [1]*10)
    metrics = {"accuracy": 0.90}
    warnings = generate_quality_warnings("classification", X, y, y_test, metrics)
    types = [w["type"] for w in warnings]
    assert "class_imbalance" in types


def test_quality_warnings_leakage_risk():
    rng = np.random.RandomState(42)
    y = rng.uniform(0, 100, size=50)
    X = pd.DataFrame({"leaky": y * 1.0001 + 0.0001, "normal": rng.randn(50)})
    y_test = y[:10]
    metrics = {"r2": 0.99, "mae": 0.01}
    warnings = generate_quality_warnings("regression", X, y, y_test, metrics)
    types = [w["type"] for w in warnings]
    assert "leakage_risk" in types


def test_quality_warnings_in_train_model_response(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
        tuning_mode="quick",
    )
    assert "warnings" in res
    assert isinstance(res["warnings"], list)


def test_quality_warnings_in_compare_response(sample_regression_csv):
    res = compare_and_train_models(
        csv_path=sample_regression_csv,
        target_column="target",
        problem_type="regression",
        candidate_algorithms=["Ridge", "Random Forest Regressor"],
        test_size=0.2,
        cv_folds=3,
        tuning_mode="quick",
    )
    assert "warnings" in res
    assert isinstance(res["warnings"], list)


def test_get_model_import_info():
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.linear_model import Ridge
    mod, name = get_model_import_info(RandomForestClassifier)
    assert mod == "sklearn.ensemble"
    assert name == "RandomForestClassifier"

    mod, name = get_model_import_info(Ridge())
    assert mod == "sklearn.linear_model"
    assert name == "Ridge"


def test_export_script_in_train_model_response(sample_classification_csv):
    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="RandomForestClassifier",
        test_size=0.2,
        tuning_mode="quick",
    )
    assert "export_script" in res
    assert isinstance(res["export_script"], str)
    assert len(res["export_script"]) > 100
    assert "def run_pipeline" in res["export_script"]
    assert "RandomForestClassifier" in res["export_script"]
    assert "ColumnTransformer" in res["export_script"]
    # Check it compiles as valid Python
    compile(res["export_script"], "<string>", "exec")


def test_export_script_in_compare_response(sample_regression_csv):
    res = compare_and_train_models(
        csv_path=sample_regression_csv,
        target_column="target",
        problem_type="regression",
        candidate_algorithms=["Ridge", "Random Forest Regressor"],
        test_size=0.2,
        cv_folds=3,
        tuning_mode="quick",
    )
    assert "export_script" in res
    assert isinstance(res["export_script"], str)
    assert len(res["export_script"]) > 100
    assert "def run_pipeline" in res["export_script"]
    compile(res["export_script"], "<string>", "exec")


def test_export_script_unsupervised_is_none():
    df = pd.DataFrame({"x": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], "y": [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]})
    with tempfile.NamedTemporaryFile(suffix=".csv", mode="w", delete=False, encoding="utf-8") as f:
        df.to_csv(f.name, index=False)
        temp_path = f.name
    try:
        res = train_model(
            csv_path=temp_path,
            problem_type="clustering",
            algorithm="KMeans",
        )
        assert res.get("export_script") is None
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


def test_export_script_actual_subprocess_run(sample_classification_csv):
    import subprocess
    import sys

    res = train_model(
        csv_path=sample_classification_csv,
        target_column="target",
        problem_type="classification",
        algorithm="LogisticRegression",
        test_size=0.2,
        tuning_mode="quick",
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

