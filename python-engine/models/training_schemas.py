from pydantic import BaseModel, Field
from typing import Dict, Any, Optional, List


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
    task_id: Optional[str] = None
    text_columns: Optional[List[str]] = None
    text_params: Optional[Dict[str, Any]] = None
