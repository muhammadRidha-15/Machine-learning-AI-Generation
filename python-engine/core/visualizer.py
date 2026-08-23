import io
import base64
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import seaborn as sns
from typing import List, Dict, Any, Optional, Union
from sklearn.metrics import (
    confusion_matrix,
    roc_curve,
    auc,
    precision_recall_curve,
    average_precision_score,
)
from sklearn.preprocessing import label_binarize


def fig_to_base64(fig: plt.Figure, close_fig: bool = True) -> str:
    """Convert matplotlib figure to base64 PNG data URL and close figure to prevent memory leaks."""
    buf = io.BytesIO()
    try:
        fig.savefig(buf, format="png", bbox_inches="tight", dpi=100)
        buf.seek(0)
        encoded = base64.b64encode(buf.read()).decode("utf-8")
        return f"data:image/png;base64,{encoded}"
    finally:
        buf.close()
        if close_fig:
            plt.close(fig)


def plot_confusion_matrix(
    y_true: Union[List[Any], np.ndarray],
    y_pred: Union[List[Any], np.ndarray],
    labels: Optional[List[Any]] = None,
    normalize: Optional[str] = None,
    title: str = "Confusion Matrix",
) -> str:
    """Generate confusion matrix heatmap plot as base64 string."""
    y_true_arr = np.asarray(y_true)
    y_pred_arr = np.asarray(y_pred)

    if labels is None:
        unique_labels = list(np.unique(np.concatenate([y_true_arr, y_pred_arr])))
    else:
        unique_labels = labels

    cm = confusion_matrix(y_true_arr, y_pred_arr, labels=unique_labels, normalize=normalize)
    fmt = ".2f" if normalize else "d"

    fig, ax = plt.subplots(figsize=(6, 5))
    sns.heatmap(
        cm,
        annot=True,
        fmt=fmt,
        cmap="Blues",
        xticklabels=unique_labels,
        yticklabels=unique_labels,
        ax=ax,
    )
    ax.set_title(title)
    ax.set_xlabel("Predicted Label")
    ax.set_ylabel("True Label")
    fig.tight_layout()

    return fig_to_base64(fig)


def plot_roc_curve(
    y_true: Union[List[Any], np.ndarray],
    y_score: Union[List[Any], np.ndarray],
    pos_label: Optional[Any] = None,
    title: str = "ROC Curve",
) -> str:
    """Generate ROC curve & AUC plot (supports binary & multiclass) as base64 string."""
    y_true_arr = np.asarray(y_true)
    y_score_arr = np.asarray(y_score)

    fig, ax = plt.subplots(figsize=(6, 5))

    classes = np.unique(y_true_arr)
    is_binary = len(classes) == 2 or y_score_arr.ndim == 1 or (y_score_arr.ndim == 2 and y_score_arr.shape[1] == 1)

    kwargs = {"pos_label": pos_label} if pos_label is not None else {}

    if is_binary:
        if y_score_arr.ndim == 2 and y_score_arr.shape[1] == 2:
            scores = y_score_arr[:, 1]
        elif y_score_arr.ndim == 2 and y_score_arr.shape[1] == 1:
            scores = y_score_arr.ravel()
        else:
            scores = y_score_arr

        fpr, tpr, _ = roc_curve(y_true_arr, scores, **kwargs)
        roc_auc = auc(fpr, tpr)

        ax.plot(fpr, tpr, color="darkorange", lw=2, label=f"ROC curve (AUC = {roc_auc:.3f})")
    else:
        # Multiclass ROC curve
        if y_score_arr.ndim != 2:
            raise ValueError("y_score must be a 2D array of class probabilities for multiclass ROC curve.")

        n_classes = len(classes)
        y_true_bin = label_binarize(y_true_arr, classes=classes)
        if y_true_bin.shape[1] == 1 and n_classes == 2:
            y_true_bin = np.hstack((1 - y_true_bin, y_true_bin))

        for i, cls in enumerate(classes):
            if i < y_score_arr.shape[1]:
                fpr, tpr, _ = roc_curve(y_true_bin[:, i], y_score_arr[:, i])
                cls_auc = auc(fpr, tpr)
                ax.plot(fpr, tpr, lw=1.5, label=f"Class {cls} (AUC = {cls_auc:.3f})")

    ax.plot([0, 1], [0, 1], color="navy", lw=1.5, linestyle="--", label="Random Chance")
    ax.set_xlim([0.0, 1.0])
    ax.set_ylim([0.0, 1.05])
    ax.set_xlabel("False Positive Rate")
    ax.set_ylabel("True Positive Rate")
    ax.set_title(title)
    ax.legend(loc="lower right")
    ax.grid(True, linestyle=":", alpha=0.6)
    fig.tight_layout()

    return fig_to_base64(fig)


def plot_precision_recall_curve(
    y_true: Union[List[Any], np.ndarray],
    y_score: Union[List[Any], np.ndarray],
    pos_label: Optional[Any] = None,
    title: str = "Precision-Recall Curve",
) -> str:
    """Generate Precision-Recall curve plot for binary classification as base64 string."""
    y_true_arr = np.asarray(y_true)
    y_score_arr = np.asarray(y_score)

    if y_score_arr.ndim == 2 and y_score_arr.shape[1] == 2:
        scores = y_score_arr[:, 1]
    elif y_score_arr.ndim == 2 and y_score_arr.shape[1] == 1:
        scores = y_score_arr.ravel()
    else:
        scores = y_score_arr

    kwargs = {"pos_label": pos_label} if pos_label is not None else {}
    precision, recall, _ = precision_recall_curve(y_true_arr, scores, **kwargs)
    ap_score = average_precision_score(y_true_arr, scores, **kwargs)

    fig, ax = plt.subplots(figsize=(6, 5))
    ax.plot(recall, precision, color="teal", lw=2, label=f"PR curve (AP = {ap_score:.3f})")
    ax.set_xlim([0.0, 1.0])
    ax.set_ylim([0.0, 1.05])
    ax.set_xlabel("Recall")
    ax.set_ylabel("Precision")
    ax.set_title(title)
    ax.legend(loc="lower left")
    ax.grid(True, linestyle=":", alpha=0.6)
    fig.tight_layout()

    return fig_to_base64(fig)


def plot_feature_importance(
    feature_names: List[str],
    importances: Union[List[float], np.ndarray],
    top_n: int = 20,
    title: str = "Feature Importance",
) -> str:
    """Generate horizontal bar chart for feature importances or coefficients as base64 string."""
    names_arr = np.asarray(feature_names)
    importances_arr = np.asarray(importances)

    if len(names_arr) != len(importances_arr):
        raise ValueError(
            f"Length mismatch: {len(names_arr)} feature names vs {len(importances_arr)} importances."
        )

    # Sort by magnitude / absolute value
    sort_idx = np.argsort(np.abs(importances_arr))[::-1]
    if top_n and top_n > 0:
        sort_idx = sort_idx[:top_n]

    # Invert for top-to-bottom barh display
    sort_idx = sort_idx[::-1]
    sorted_names = names_arr[sort_idx]
    sorted_values = importances_arr[sort_idx]

    fig, ax = plt.subplots(figsize=(7, max(4, len(sorted_names) * 0.3)))
    colors = ["cornflowerblue" if v >= 0 else "lightcoral" for v in sorted_values]
    ax.barh(range(len(sorted_names)), sorted_values, align="center", color=colors)
    ax.set_yticks(range(len(sorted_names)))
    ax.set_yticklabels(sorted_names)
    ax.set_xlabel("Importance / Coefficient")
    ax.set_title(title)
    ax.grid(True, axis="x", linestyle=":", alpha=0.6)
    fig.tight_layout()

    return fig_to_base64(fig)


def plot_residuals(
    y_true: Union[List[float], np.ndarray],
    y_pred: Union[List[float], np.ndarray],
    title: str = "Residuals Plot",
) -> str:
    """Generate regression actual vs predicted & residual distribution plot as base64 string."""
    y_true_arr = np.asarray(y_true, dtype=float)
    y_pred_arr = np.asarray(y_pred, dtype=float)
    residuals = y_true_arr - y_pred_arr

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11, 4.5))

    # Subplot 1: Actual vs Predicted
    ax1.scatter(y_pred_arr, y_true_arr, alpha=0.6, edgecolors="k", linewidths=0.5, color="steelblue")
    min_val = min(y_true_arr.min(), y_pred_arr.min())
    max_val = max(y_true_arr.max(), y_pred_arr.max())
    ax1.plot([min_val, max_val], [min_val, max_val], "r--", lw=1.5, label="Perfect Fit (y = x)")
    ax1.set_xlabel("Predicted Values")
    ax1.set_ylabel("Actual Values")
    ax1.set_title("Actual vs Predicted")
    ax1.legend()
    ax1.grid(True, linestyle=":", alpha=0.6)

    # Subplot 2: Residuals Distribution & Residuals vs Predicted
    sns.histplot(residuals, kde=True, ax=ax2, color="mediumpurple", bins="auto")
    ax2.set_xlabel("Residual (Actual - Predicted)")
    ax2.set_ylabel("Frequency")
    ax2.set_title("Residual Distribution")
    ax2.axvline(0, color="red", linestyle="--", linewidth=1.5)
    ax2.grid(True, linestyle=":", alpha=0.6)

    fig.suptitle(title, fontsize=14, y=1.02)
    fig.tight_layout()

    return fig_to_base64(fig)


def generate_evaluation_plots(
    problem_type: str,
    y_true: Any,
    y_pred: Any,
    y_score: Optional[Any] = None,
    feature_names: Optional[List[str]] = None,
    importances: Optional[Union[List[float], np.ndarray]] = None,
) -> Dict[str, str]:
    """Generate dictionary of all applicable evaluation plots based on problem type."""
    plots: Dict[str, str] = {}
    is_classification = problem_type.lower() == "classification"

    if is_classification:
        plots["confusion_matrix"] = plot_confusion_matrix(y_true, y_pred)
        if y_score is not None:
            try:
                plots["roc_curve"] = plot_roc_curve(y_true, y_score)
            except Exception:
                pass
            try:
                plots["precision_recall_curve"] = plot_precision_recall_curve(y_true, y_score)
            except Exception:
                pass
    else:
        plots["residuals"] = plot_residuals(y_true, y_pred)

    if feature_names is not None and importances is not None and len(feature_names) > 0:
        try:
            plots["feature_importance"] = plot_feature_importance(feature_names, importances)
        except Exception:
            pass

    return plots
