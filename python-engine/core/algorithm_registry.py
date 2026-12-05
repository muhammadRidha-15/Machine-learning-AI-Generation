from typing import Dict, Any, Optional, Type
import inspect

from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import (
    RandomForestClassifier, GradientBoostingClassifier, AdaBoostClassifier, ExtraTreesClassifier,
)
from sklearn.tree import DecisionTreeClassifier
from sklearn.svm import SVC
from sklearn.neighbors import KNeighborsClassifier
from sklearn.naive_bayes import GaussianNB
from sklearn.neural_network import MLPClassifier

# Optional 3rd-party libraries
try:
    from xgboost import XGBClassifier
except ImportError:
    XGBClassifier = None

try:
    from lightgbm import LGBMClassifier
except ImportError:
    LGBMClassifier = None

try:
    from catboost import CatBoostClassifier
except ImportError:
    CatBoostClassifier = None

from core.task_types import lookup as lookup_task


def normalize_name(name: str) -> str:
    return name.lower().replace(" ", "").replace("-", "").replace("_", "").replace("/", "")


_CLASSIFICATION_MAP: Dict[str, Optional[Type]] = {
    "logisticregression": LogisticRegression,
    "randomforestclassifier": RandomForestClassifier,
    "randomforest": RandomForestClassifier,
    "decisiontreeclassifier": DecisionTreeClassifier,
    "decisiontree": DecisionTreeClassifier,
    "gradientboostingclassifier": GradientBoostingClassifier,
    "gradientboosting": GradientBoostingClassifier,
    "svc": SVC,
    "supportvectorclassifier": SVC,
    "svm": SVC,
    "kneighborsclassifier": KNeighborsClassifier,
    "knn": KNeighborsClassifier,
    "gaussiannb": GaussianNB,
    "naivebayes": GaussianNB,
    "adaboostclassifier": AdaBoostClassifier,
    "adaboost": AdaBoostClassifier,
    "extratreesclassifier": ExtraTreesClassifier,
    "extratrees": ExtraTreesClassifier,
    "xgbclassifier": XGBClassifier,
    "xgboostclassifier": XGBClassifier,
    "xgboost": XGBClassifier,
    "xgboostlightgbm": XGBClassifier,
    "lgbmclassifier": LGBMClassifier,
    "lightgbmclassifier": LGBMClassifier,
    "lightgbm": LGBMClassifier,
    "catboostclassifier": CatBoostClassifier,
    "catboost": CatBoostClassifier,
}

_DEEP_LEARNING_MAP: Dict[str, Optional[Type]] = {
    "mlpclassifier": MLPClassifier,
    "mlp": MLPClassifier,
    "mlpneuralnetwork": MLPClassifier,
    "neuralnetwork": MLPClassifier,
}

MODEL_MAPS: Dict[str, Dict[str, Optional[Type]]] = {
    "classification": _CLASSIFICATION_MAP,
    "deep_learning": _DEEP_LEARNING_MAP,
}


def get_model_class(problem_type: str, algorithm: str) -> Type:
    norm_alg = normalize_name(algorithm)
    task = lookup_task(problem_type)

    # Jenis tugas tak dikenal tidak jatuh ke katalog klasifikasi.
    for map_name in (task.model_maps if task else ()):
        model_cls = MODEL_MAPS.get(map_name, {}).get(norm_alg)
        if model_cls is not None:
            return model_cls

    raise ValueError(f"Unsupported algorithm '{algorithm}' for problem type '{problem_type}'.")


def get_model_import_info(model) -> tuple:
    cls = type(model) if not isinstance(model, type) else model
    module = cls.__module__
    name = cls.__name__

    # Normalize internal private submodules (e.g. sklearn.ensemble._forest -> sklearn.ensemble)
    if module.startswith("sklearn."):
        parts = module.split(".")
        if len(parts) >= 3 and parts[2].startswith("_"):
            module = f"{parts[0]}.{parts[1]}"

    return (module, name)


def create_model(model_cls: Type, hyperparams: Optional[Dict[str, Any]] = None):
    params: Dict[str, Any] = {}

    sig = inspect.signature(model_cls.__init__)
    if "random_state" in sig.parameters:
        params["random_state"] = 42

    if hyperparams:
        params.update(hyperparams)

    if model_cls == LogisticRegression and "max_iter" not in params:
        params["max_iter"] = 1000
    if model_cls == SVC and "probability" not in params:
        params["probability"] = True

    try:
        return model_cls(**params)
    except TypeError:
        params.pop("random_state", None)
    return model_cls(**params)
