"""Kontrak task-type registry: satu sumber metadata untuk semua jenis tugas."""

import pytest

from core import task_types
from core.algorithm_registry import get_model_class


def test_every_task_name_resolves_to_single_descriptor():
    for task in task_types.TASK_TYPES:
        for name in task.names:
            assert task_types.lookup(name) is task


def test_unknown_problem_type_is_unmapped():
    for problem_type in ("time_series", "regression", "clustering", "anomaly_detection", ""):
        assert task_types.lookup(problem_type) is None
    assert task_types.lookup(None) is None


def test_ensure_classification_accepts_classification_aliases():
    for name in ("classification", "binary_classification", "multiclass_classification", "Classification"):
        assert task_types.ensure_classification(name).id == "classification"


def test_ensure_classification_rejects_other_task_types():
    for problem_type in ("regression", "clustering", "anomaly_detection", "time_series"):
        with pytest.raises(ValueError, match="Hanya tugas klasifikasi"):
            task_types.ensure_classification(problem_type)


def test_default_candidates_come_from_registry():
    assert task_types.default_candidates("classification") == [
        "XGBoost",
        "Random Forest",
        "Logistic Regression",
        "Support Vector Machine (SVM)",
        "Neural Network (MLP Classifier)",
    ]
    assert task_types.default_candidates("regression") == []


def test_model_map_per_task():
    assert task_types.lookup("classification").model_maps == ("classification", "deep_learning")
    assert get_model_class("classification", "mlp").__name__ == "MLPClassifier"
    assert get_model_class("classification", "Random Forest").__name__ == "RandomForestClassifier"


def test_removed_algorithms_are_rejected():
    for removed in ("KNN", "Naive Bayes", "Decision Tree", "Gradient Boosting", "AdaBoost", "Extra Trees", "LightGBM", "CatBoost"):
        with pytest.raises(ValueError, match="Unsupported algorithm"):
            get_model_class("classification", removed)


def test_model_resolution_is_task_scoped():
    with pytest.raises(ValueError, match="Unsupported algorithm"):
        get_model_class("regression", "Random Forest")
    with pytest.raises(ValueError, match="Unsupported algorithm"):
        get_model_class("classification", "KMeans")


def test_unsupported_algorithm_still_raises():
    with pytest.raises(ValueError, match="Unsupported algorithm"):
        get_model_class("classification", "not_a_model")
