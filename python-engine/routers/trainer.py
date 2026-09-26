from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Dict, Any, Optional, List
from core.trainer import train_model, compare_and_train_models

router = APIRouter()


class TrainRequest(BaseModel):
    csv_path: Optional[str] = None
    target_column: Optional[str] = None
    problem_type: Optional[str] = None
    task_type: Optional[str] = None
    algorithm: Optional[str] = "Random Forest"
    candidates: Optional[List[str]] = None
    candidate_algorithms: Optional[List[str]] = None
    test_size: Optional[float] = Field(default=0.2, ge=0.05, le=0.5)
    train_ratio: Optional[float] = None
    hyperparams: Optional[Dict[str, Any]] = None
    hyperparameters: Optional[Dict[str, Any]] = None
    random_state: Optional[int] = 42
    cv_folds: Optional[int] = 5
    tuning_mode: Optional[str] = "balanced"
    task_id: Optional[str] = None


@router.post("/train")
@router.post("/")
async def train_endpoint(request: TrainRequest):
    """API endpoint to train a model or compare multiple candidate models with tuning."""
    try:
        if not request.csv_path:
            raise ValueError("csv_path must be provided for model training.")

        prob_type = request.problem_type or request.task_type or "classification"
        hparams = request.hyperparams if request.hyperparams is not None else request.hyperparameters
        t_size = request.test_size if request.test_size is not None else 0.2
        if request.train_ratio is not None:
            t_size = max(0.05, min(0.5, round(1.0 - request.train_ratio, 4)))

        candidate_list = request.candidates or request.candidate_algorithms
        cv_folds_count = request.cv_folds if request.cv_folds is not None else 5
        tuning_strategy = request.tuning_mode or "balanced"

        if candidate_list and len(candidate_list) > 1:
            result = compare_and_train_models(
                csv_path=request.csv_path,
                target_column=request.target_column,
                problem_type=prob_type,
                candidate_algorithms=candidate_list,
                test_size=t_size,
                cv_folds=cv_folds_count,
                tuning_mode=tuning_strategy,
                hyperparams=hparams,
                task_id=request.task_id,
            )
        else:
            algo = candidate_list[0] if (candidate_list and len(candidate_list) == 1) else (request.algorithm or "Random Forest")
            result = train_model(
                csv_path=request.csv_path,
                target_column=request.target_column,
                problem_type=prob_type,
                algorithm=algo,
                test_size=t_size,
                cv_folds=cv_folds_count,
                tuning_mode=tuning_strategy,
                hyperparams=hparams,
                task_id=request.task_id,
            )
        return result
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Model training failed: {str(e)}")
