from pydantic import BaseModel
from typing import List, Optional, Union, Any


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
