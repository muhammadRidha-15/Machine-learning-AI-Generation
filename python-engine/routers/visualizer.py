from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import List, Dict, Any, Optional, Union

from core.visualizer import (
    plot_confusion_matrix,
    plot_roc_curve,
    plot_precision_recall_curve,
    plot_feature_importance,
    plot_residuals,
    generate_evaluation_plots,
)

router = APIRouter()


class ConfusionMatrixRequest(BaseModel):
    y_true: List[Any]
    y_pred: List[Any]
    labels: Optional[List[Any]] = None
    normalize: Optional[str] = None
    title: Optional[str] = "Confusion Matrix"


class RocCurveRequest(BaseModel):
    y_true: List[Any]
    y_score: Union[List[float], List[List[float]]]
    pos_label: Optional[Any] = None
    title: Optional[str] = "ROC Curve"


class PrecisionRecallRequest(BaseModel):
    y_true: List[Any]
    y_score: Union[List[float], List[List[float]]]
    pos_label: Optional[Any] = None
    title: Optional[str] = "Precision-Recall Curve"


class FeatureImportanceRequest(BaseModel):
    feature_names: List[str]
    importances: List[float]
    top_n: Optional[int] = 20
    title: Optional[str] = "Feature Importance"


class ResidualsRequest(BaseModel):
    y_true: List[float]
    y_pred: List[float]
    title: Optional[str] = "Residuals Plot"


class EvaluatePlotsRequest(BaseModel):
    problem_type: str
    y_true: List[Any]
    y_pred: List[Any]
    y_score: Optional[Union[List[float], List[List[float]]]] = None
    feature_names: Optional[List[str]] = None
    importances: Optional[List[float]] = None


@router.post("/confusion-matrix")
async def confusion_matrix_endpoint(request: ConfusionMatrixRequest):
    try:
        image = plot_confusion_matrix(
            y_true=request.y_true,
            y_pred=request.y_pred,
            labels=request.labels,
            normalize=request.normalize,
            title=request.title or "Confusion Matrix",
        )
        return {"plot": image, "image": image}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/roc-curve")
async def roc_curve_endpoint(request: RocCurveRequest):
    try:
        image = plot_roc_curve(
            y_true=request.y_true,
            y_score=request.y_score,
            pos_label=request.pos_label,
            title=request.title or "ROC Curve",
        )
        return {"plot": image, "image": image}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/precision-recall")
async def precision_recall_endpoint(request: PrecisionRecallRequest):
    try:
        image = plot_precision_recall_curve(
            y_true=request.y_true,
            y_score=request.y_score,
            pos_label=request.pos_label,
            title=request.title or "Precision-Recall Curve",
        )
        return {"plot": image, "image": image}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/feature-importance")
async def feature_importance_endpoint(request: FeatureImportanceRequest):
    try:
        image = plot_feature_importance(
            feature_names=request.feature_names,
            importances=request.importances,
            top_n=request.top_n or 20,
            title=request.title or "Feature Importance",
        )
        return {"plot": image, "image": image}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/residuals")
async def residuals_endpoint(request: ResidualsRequest):
    try:
        image = plot_residuals(
            y_true=request.y_true,
            y_pred=request.y_pred,
            title=request.title or "Residuals Plot",
        )
        return {"plot": image, "image": image}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/evaluate")
@router.post("/all")
async def evaluate_plots_endpoint(request: EvaluatePlotsRequest):
    try:
        plots = generate_evaluation_plots(
            problem_type=request.problem_type,
            y_true=request.y_true,
            y_pred=request.y_pred,
            y_score=request.y_score,
            feature_names=request.feature_names,
            importances=request.importances,
        )
        return {"plots": plots}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
