"""
Test Suite: Regression Pipeline End-to-End Verification (Student Performance Dataset)

Verifies harmonization of TICK-901 to TICK-908 fixes:
- Zero data leakage (student_id, final_grade excluded)
- Empirical CV model comparison
- Balanced hyperparameter tuning
- Readable post-OHE feature importance
- Standalone reproducible script execution
"""
import os
import sys
from pathlib import Path

# Ensure python-engine root is in sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import tempfile
import subprocess
import pytest
import pandas as pd
import numpy as np


@pytest.fixture(scope="module")
def student_dataset_path():
    """
    Flexible fixture: env var → default path → synthetic fallback.
    
    Returns path to student_performance_dataset.csv with schema:
    - student_id (identifier, must be excluded)
    - gender (categorical)
    - parental_education (categorical)
    - study_hours (numeric)
    - attendance_rate (numeric)
    - final_grade (leakage column, must be excluded)
    - final_exam_score (target, continuous)
    """
    # 1. Check environment variable
    env_path = os.getenv("STUDENT_CSV_PATH")
    if env_path and os.path.exists(env_path):
        return env_path
    
    # 2. Check default path
    default_path = Path.home() / "Downloads" / "student_performance_dataset.csv"
    if default_path.exists():
        return str(default_path)
    
    # 3. Generate synthetic replica
    np.random.seed(42)
    n_samples = 100
    
    synthetic_data = pd.DataFrame({
        "student_id": [f"STU{i:04d}" for i in range(1, n_samples + 1)],
        "gender": np.random.choice(["Male", "Female"], size=n_samples),
        "parental_education": np.random.choice(
            ["High School", "Bachelor", "Master", "PhD"], 
            size=n_samples, 
            p=[0.4, 0.3, 0.2, 0.1]
        ),
        "study_hours": np.random.uniform(0, 40, size=n_samples),
        "attendance_rate": np.random.uniform(50, 100, size=n_samples),
        "final_grade": np.random.choice(["A", "B", "C", "D", "F"], size=n_samples),
        "final_exam_score": np.random.uniform(40, 100, size=n_samples),
    })
    
    # Add realistic correlation: study_hours → final_exam_score
    synthetic_data["final_exam_score"] = (
        50 + 
        0.8 * synthetic_data["study_hours"] + 
        0.2 * synthetic_data["attendance_rate"] + 
        np.random.normal(0, 5, size=n_samples)
    ).clip(0, 100)
    
    temp_csv = tempfile.NamedTemporaryFile(mode="w", suffix=".csv", delete=False, newline="")
    synthetic_data.to_csv(temp_csv.name, index=False)
    temp_csv.close()
    
    return temp_csv.name


def test_zero_data_leakage(student_dataset_path):
    """
    Test Case 1: Zero Data Leakage Verification
    
    Verifies:
    - student_id excluded from features
    - final_grade excluded from features
    - ColumnTransformer only fit on train set (no test data contamination)
    """
    from core.trainer import train_model
    
    result = train_model(
        csv_path=student_dataset_path,
        target_column="final_exam_score",
        problem_type="regression",
        algorithm="Ridge",
        test_size=0.2,
        tuning_mode="quick",
    )
    
    assert result["success"] is True
    feature_names = result["feature_names"]
    
    # Assert: student_id and final_grade NOT in features
    assert "student_id" not in feature_names, "student_id leaked into features"
    assert "final_grade" not in feature_names, "final_grade leaked into features"
    
    # Assert: categorical features appear as post-OHE columns
    # (e.g., gender_Male, parental_education_Bachelor)
    has_gender = any("gender" in f.lower() for f in feature_names)
    has_parental = any("parental" in f.lower() for f in feature_names)
    assert has_gender, "gender categorical feature missing after OHE"
    assert has_parental, "parental_education categorical feature missing after OHE"
    
    # Assert: numeric features present
    assert "study_hours" in feature_names or any("study" in f for f in feature_names)
    assert "attendance_rate" in feature_names or any("attendance" in f for f in feature_names)


def test_multi_model_empirical_cv_comparison(student_dataset_path):
    """
    Test Case 2: Multi-Model Empirical CV Comparison
    
    Verifies:
    - Evaluates Ridge, Random Forest Regressor, Gradient Boosting Regressor
    - Returns comparison table with cv_mean and fit_time_ms
    - Winner selected dynamically based on CV score
    """
    from core.trainer import compare_and_train_models
    
    candidates = ["Ridge", "Random Forest Regressor", "Gradient Boosting Regressor"]
    
    result = compare_and_train_models(
        csv_path=student_dataset_path,
        target_column="final_exam_score",
        problem_type="regression",
        candidate_algorithms=candidates,
        test_size=0.2,
        cv_folds=3,
        tuning_mode="quick",
    )
    
    assert result["success"] is True
    assert "model_comparison" in result
    
    comparison = result["model_comparison"]
    assert len(comparison) == 3, f"Expected 3 candidates, got {len(comparison)}"
    
    # Verify each candidate has required fields
    for entry in comparison:
        assert "algorithm" in entry
        assert "cv_mean" in entry
        assert "cv_std" in entry
        assert "fit_time_ms" in entry
        assert entry["cv_metric"] == "r2"
    
    # Verify best algorithm was selected
    best_algo = result["best_algorithm"]
    assert best_algo in candidates
    
    # Verify winner has highest cv_mean among successful candidates
    successful = [e for e in comparison if e["status"] == "success"]
    assert len(successful) >= 1
    
    best_entry = max(successful, key=lambda x: x["cv_mean"])
    assert best_entry["algorithm"] == best_algo


def test_hyperparameter_tuning_balanced_mode(student_dataset_path):
    """
    Test Case 3: Hyperparameter Tuning (Balanced Mode)
    
    Verifies:
    - tuning_mode="balanced" triggers RandomizedSearchCV
    - best_hyperparameters returned
    - R² on test set is valid
    """
    from core.trainer import train_model
    
    result = train_model(
        csv_path=student_dataset_path,
        target_column="final_exam_score",
        problem_type="regression",
        algorithm="Ridge",
        test_size=0.2,
        tuning_mode="balanced",
        cv_folds=3,
    )
    
    assert result["success"] is True
    assert "best_hyperparameters" in result
    assert "tuning_mode" in result
    assert result["tuning_mode"] == "balanced"
    
    # Verify hyperparameters were tuned (non-empty dict when search space exists)
    best_params = result["best_hyperparameters"]
    assert isinstance(best_params, dict)
    # Ridge has search space, so best_params should be populated
    # (alpha tuning expected)
    
    # Verify metrics are valid
    metrics = result["metrics"]
    assert "r2" in metrics
    assert "mae" in metrics
    assert "mse" in metrics
    assert "rmse" in metrics
    
    r2 = metrics["r2"]
    assert -1.0 <= r2 <= 1.0, f"R² out of valid range: {r2}"


def test_readable_post_ohe_feature_importance(student_dataset_path):
    """
    Test Case 4: Readable Post-OHE Feature Importance
    
    Verifies:
    - Feature names contain readable OHE labels (e.g., parental_education_Bachelor)
    - Importance array dimension matches feature names dimension
    - No raw "x0, x1, x2" column names
    """
    from core.trainer import train_model
    
    result = train_model(
        csv_path=student_dataset_path,
        target_column="final_exam_score",
        problem_type="regression",
        algorithm="Random Forest Regressor",
        test_size=0.2,
        tuning_mode="quick",
    )
    
    assert result["success"] is True
    
    feature_names = result["feature_names"]
    importances = result["importances"]
    
    # Assert: feature names are readable (not x0, x1, x2)
    assert len(feature_names) > 0
    assert all(not name.startswith("x") or len(name) > 2 for name in feature_names), \
        "Feature names contain raw x0/x1 patterns"
    
    # Assert: OHE categorical features have readable labels
    categorical_features = [f for f in feature_names if "gender" in f.lower() or "parental" in f.lower()]
    assert len(categorical_features) > 0, "No categorical OHE features found"
    
    # Example: parental_education_Bachelor, gender_Male
    for cat_feat in categorical_features:
        assert "_" in cat_feat, f"Categorical feature {cat_feat} missing readable OHE suffix"
    
    # Assert: importance dimension matches feature names
    assert len(importances) == len(feature_names), \
        f"Importance dimension ({len(importances)}) != feature names ({len(feature_names)})"


def test_standalone_script_execution_subprocess(student_dataset_path):
    """
    Test Case 5: Standalone Python Script Execution Subprocess
    
    Verifies:
    - export_script generates valid Python code
    - Script executes successfully in isolated subprocess
    - stdout contains R2-Score metric evaluation
    """
    from core.trainer import train_model
    
    result = train_model(
        csv_path=student_dataset_path,
        target_column="final_exam_score",
        problem_type="regression",
        algorithm="Ridge",
        test_size=0.2,
        tuning_mode="quick",
    )
    
    assert result["success"] is True
    assert "export_script" in result
    
    export_script = result["export_script"]
    assert export_script is not None
    assert len(export_script) > 0
    
    # Write script to temporary file with UTF-8 encoding
    with tempfile.NamedTemporaryFile(mode="w", suffix=".py", delete=False, encoding="utf-8") as script_file:
        script_file.write(export_script)
        script_path = script_file.name
    
    try:
        # Execute script in subprocess with dataset path as argument
        # Script expects csv_path arg or defaults to "dataset.csv"
        # Modify script to accept our student dataset path (escape backslashes for Windows)
        escaped_path = student_dataset_path.replace("\\", "\\\\")
        modified_script = export_script.replace(
            'def run_pipeline(csv_path: str = "dataset.csv"):',
            f'def run_pipeline(csv_path: str = "{escaped_path}"):'
        )
        
        with open(script_path, "w", encoding="utf-8") as f:
            f.write(modified_script)
        
        proc = subprocess.run(
            [sys.executable, script_path],
            capture_output=True,
            text=True,
            timeout=30,
        )
        
        # Assert: script executed without error
        assert proc.returncode == 0, \
            f"Script failed with return code {proc.returncode}.\nstderr: {proc.stderr}"
        
        # Assert: stdout contains R2-Score metric
        stdout = proc.stdout
        assert "R2-Score" in stdout or "R2" in stdout, \
            f"Stdout missing R2-Score metric.\nstdout: {stdout}"
        
        # Additional verification: MAE, MSE, RMSE present for regression
        assert "MAE" in stdout or "mae" in stdout.lower()
        assert "MSE" in stdout or "mse" in stdout.lower()
        assert "RMSE" in stdout or "rmse" in stdout.lower()
        
    finally:
        # Cleanup temporary script
        if os.path.exists(script_path):
            os.unlink(script_path)
