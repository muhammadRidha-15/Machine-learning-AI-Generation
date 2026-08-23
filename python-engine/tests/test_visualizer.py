import pytest
import matplotlib.pyplot as plt
from fastapi.testclient import TestClient
from main import app
from core.visualizer import (
    plot_confusion_matrix,
    plot_roc_curve,
    plot_precision_recall_curve,
    plot_feature_importance,
    plot_residuals,
    generate_evaluation_plots,
)

client = TestClient(app)


def test_plot_confusion_matrix():
    plt.close("all")
    y_true = [0, 1, 0, 1, 0, 1]
    y_pred = [0, 1, 0, 0, 0, 1]
    result = plot_confusion_matrix(y_true, y_pred)

    assert isinstance(result, str)
    assert result.startswith("data:image/png;base64,")
    # Verify figure was closed
    assert len(plt.get_fignums()) == 0


def test_plot_roc_curve_binary():
    plt.close("all")
    y_true = [0, 0, 1, 1]
    y_score = [0.1, 0.4, 0.35, 0.8]
    result = plot_roc_curve(y_true, y_score)

    assert isinstance(result, str)
    assert result.startswith("data:image/png;base64,")
    assert len(plt.get_fignums()) == 0


def test_plot_roc_curve_multiclass():
    plt.close("all")
    y_true = [0, 1, 2, 0, 1, 2]
    y_score = [
        [0.8, 0.1, 0.1],
        [0.2, 0.7, 0.1],
        [0.1, 0.2, 0.7],
        [0.6, 0.3, 0.1],
        [0.1, 0.8, 0.1],
        [0.2, 0.1, 0.7],
    ]
    result = plot_roc_curve(y_true, y_score)

    assert isinstance(result, str)
    assert result.startswith("data:image/png;base64,")
    assert len(plt.get_fignums()) == 0


def test_plot_precision_recall_curve():
    plt.close("all")
    y_true = [0, 1, 0, 1, 1, 0]
    y_score = [0.1, 0.9, 0.2, 0.8, 0.7, 0.3]
    result = plot_precision_recall_curve(y_true, y_score)

    assert isinstance(result, str)
    assert result.startswith("data:image/png;base64,")
    assert len(plt.get_fignums()) == 0


def test_plot_feature_importance():
    plt.close("all")
    features = ["age", "income", "education", "score"]
    importances = [0.4, 0.3, -0.2, 0.1]
    result = plot_feature_importance(features, importances, top_n=3)

    assert isinstance(result, str)
    assert result.startswith("data:image/png;base64,")
    assert len(plt.get_fignums()) == 0


def test_plot_residuals():
    plt.close("all")
    y_true = [10.0, 20.0, 30.0, 40.0, 50.0]
    y_pred = [10.5, 19.5, 31.0, 39.0, 50.2]
    result = plot_residuals(y_true, y_pred)

    assert isinstance(result, str)
    assert result.startswith("data:image/png;base64,")
    assert len(plt.get_fignums()) == 0


def test_generate_evaluation_plots():
    plt.close("all")
    # Classification
    y_true = [0, 1, 0, 1]
    y_pred = [0, 1, 0, 0]
    y_score = [0.1, 0.9, 0.2, 0.4]
    features = ["f1", "f2"]
    importances = [0.6, 0.4]

    clf_plots = generate_evaluation_plots(
        problem_type="classification",
        y_true=y_true,
        y_pred=y_pred,
        y_score=y_score,
        feature_names=features,
        importances=importances,
    )
    assert "confusion_matrix" in clf_plots
    assert "roc_curve" in clf_plots
    assert "precision_recall_curve" in clf_plots
    assert "feature_importance" in clf_plots

    # Regression
    y_true_reg = [1.0, 2.0, 3.0]
    y_pred_reg = [1.1, 1.9, 3.0]
    reg_plots = generate_evaluation_plots(
        problem_type="regression",
        y_true=y_true_reg,
        y_pred=y_pred_reg,
        feature_names=features,
        importances=importances,
    )
    assert "residuals" in reg_plots
    assert "feature_importance" in reg_plots
    assert len(plt.get_fignums()) == 0


def test_router_endpoints():
    plt.close("all")
    # 1. Confusion matrix endpoint
    resp = client.post(
        "/plots/confusion-matrix",
        json={"y_true": [0, 1, 0], "y_pred": [0, 1, 1]},
    )
    assert resp.status_code == 200
    assert "image" in resp.json()
    assert resp.json()["image"].startswith("data:image/png;base64,")

    # 2. ROC Curve endpoint
    resp = client.post(
        "/plots/roc-curve",
        json={"y_true": [0, 1, 0, 1], "y_score": [0.1, 0.8, 0.2, 0.9]},
    )
    assert resp.status_code == 200
    assert resp.json()["image"].startswith("data:image/png;base64,")

    # 3. Precision-Recall endpoint
    resp = client.post(
        "/plots/precision-recall",
        json={"y_true": [0, 1, 0, 1], "y_score": [0.1, 0.8, 0.2, 0.9]},
    )
    assert resp.status_code == 200
    assert resp.json()["image"].startswith("data:image/png;base64,")

    # 4. Feature Importance endpoint
    resp = client.post(
        "/plots/feature-importance",
        json={"feature_names": ["a", "b"], "importances": [0.5, -0.3]},
    )
    assert resp.status_code == 200
    assert resp.json()["image"].startswith("data:image/png;base64,")

    # 5. Residuals endpoint
    resp = client.post(
        "/plots/residuals",
        json={"y_true": [1.0, 2.0], "y_pred": [1.1, 1.9]},
    )
    assert resp.status_code == 200
    assert resp.json()["image"].startswith("data:image/png;base64,")

    # 6. Evaluate endpoint
    resp = client.post(
        "/plots/evaluate",
        json={
            "problem_type": "classification",
            "y_true": [0, 1, 0, 1],
            "y_pred": [0, 1, 0, 0],
            "y_score": [0.1, 0.9, 0.2, 0.4],
        },
    )
    assert resp.status_code == 200
    assert "plots" in resp.json()
    assert "confusion_matrix" in resp.json()["plots"]

    assert len(plt.get_fignums()) == 0
