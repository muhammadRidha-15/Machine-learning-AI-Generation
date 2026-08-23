import os
import tempfile
import pandas as pd
import pytest
from core.trainer import train_model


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
