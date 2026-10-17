from fastapi import APIRouter, HTTPException
from starlette.concurrency import run_in_threadpool

from core.visualizer import (
    generate_evaluation_plots,
    plot_confusion_matrix,
    plot_feature_importance,
    plot_precision_recall_curve,
    plot_residuals,
    plot_roc_curve,
)
from models.visualizer_schemas import (
    ConfusionMatrixRequest,
    EvaluatePlotsRequest,
    FeatureImportanceRequest,
    PrecisionRecallRequest,
    ResidualsRequest,
    RocCurveRequest,
)

router = APIRouter()


@router.post("/confusion-matrix")
async def confusion_matrix_endpoint(request: ConfusionMatrixRequest):
    try:
        image = await run_in_threadpool(
            plot_confusion_matrix,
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
        image = await run_in_threadpool(
            plot_roc_curve,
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
        image = await run_in_threadpool(
            plot_precision_recall_curve,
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
        image = await run_in_threadpool(
            plot_feature_importance,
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
        image = await run_in_threadpool(
            plot_residuals,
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
        plots = await run_in_threadpool(
            generate_evaluation_plots,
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
