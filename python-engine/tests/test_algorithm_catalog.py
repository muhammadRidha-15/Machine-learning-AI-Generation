"""Tes single-source algorithm catalog (ai-reference/algorithms/catalog.json)."""

import json

import pytest

from core import algorithm_registry, task_types, trainer
from core.trainer import SCALE_SENSITIVE_MODELS


CORE_IDS = {
    "xgboost",
    "random_forest",
    "logistic_regression",
    "svm",
    "mlp_classifier",
}


def test_catalog_loads_five_core_models():
    entries = algorithm_registry.load_catalog()
    assert len(entries) == 5
    assert {entry["id"] for entry in entries} == CORE_IDS
    assert all(entry["category"] == "classification" for entry in entries)


def test_default_candidates_and_task_types_follow_catalog():
    expected = [
        "XGBoost",
        "Random Forest",
        "Logistic Regression",
        "Support Vector Machine (SVM)",
        "Neural Network (MLP Classifier)",
    ]
    assert algorithm_registry.default_candidate_names("classification") == expected
    assert list(task_types.TASK_TYPES[0].candidates) == expected


def test_scale_sensitive_models_follow_catalog():
    assert SCALE_SENSITIVE_MODELS == trainer.get_scale_sensitive_models()
    names = {cls.__name__ for cls in SCALE_SENSITIVE_MODELS}
    assert names == {"LogisticRegression", "SVC", "MLPClassifier"}
    assert algorithm_registry.is_scale_sensitive_algorithm("Logistic Regression") is True
    assert algorithm_registry.is_scale_sensitive_algorithm("logistic") is True
    assert algorithm_registry.is_scale_sensitive_algorithm("XGBoost") is False
    assert algorithm_registry.is_scale_sensitive_algorithm("Random Forest") is False
    assert algorithm_registry.is_scale_sensitive_algorithm("Gradient Boosting") is False


def test_catalog_extensibility_with_temp_catalog(tmp_path):
    entries = algorithm_registry.load_catalog()
    extra = {
        "id": "extra_trees",
        "name": "Extra Trees",
        "category": "classification",
        "description": "Dummy extra model",
        "short_explanation": "Dummy tambahan untuk uji extensibility.",
        "icon": "TreeDeciduous",
        "base_score": 70,
        "default_candidate": True,
        "requires_scaling": True,
        "handles_categorical_natively": False,
        "availability": "experimental",
        "python_module": "sklearn.ensemble",
        "python_class": "ExtraTreesClassifier",
        "required_package": None,
        "init_snippet": "from sklearn.ensemble import ExtraTreesClassifier; ExtraTreesClassifier(random_state=42)",
        "guide_file": "classification/extra-trees.md",
        "aliases": ["et", "extratrees", "extratreesclassifier"],
    }
    catalog_path = tmp_path / "catalog.json"
    catalog_path.write_text(json.dumps(entries + [extra]), encoding="utf-8")

    loaded = algorithm_registry.load_catalog(catalog_path)
    assert len(loaded) == 6
    assert "Extra Trees" in algorithm_registry.default_candidate_names("classification", loaded)

    maps, required = algorithm_registry.build_model_registry(loaded)
    assert maps["classification"]["extratrees"].__name__ == "ExtraTreesClassifier"
    assert required == {}

    scale_names = {
        cls.__name__ for cls in algorithm_registry.get_scale_sensitive_models(loaded)
    }
    assert "ExtraTreesClassifier" in scale_names
    assert algorithm_registry.is_scale_sensitive_algorithm("et", loaded) is True


def test_missing_required_package_keeps_clear_message(monkeypatch):
    monkeypatch.setattr(
        algorithm_registry,
        "MODEL_MAPS",
        {"classification": {"fakeboost": None}, "deep_learning": {}},
    )
    monkeypatch.setattr(
        algorithm_registry,
        "_REQUIRED_PACKAGES",
        {"fakeboost": "xgboost"},
    )
    with pytest.raises(ValueError, match="Paket 'xgboost' belum terpasang"):
        algorithm_registry.get_model_class("classification", "FakeBoost")
