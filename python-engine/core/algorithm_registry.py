from typing import Dict, Any, Optional, Type
from sklearn.linear_model import LogisticRegression, LinearRegression, Ridge, Lasso, ElasticNet
from sklearn.ensemble import (
    RandomForestClassifier, GradientBoostingClassifier, AdaBoostClassifier, ExtraTreesClassifier,
    RandomForestRegressor, GradientBoostingRegressor
)
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor
from sklearn.svm import SVC, SVR
from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor
from sklearn.naive_bayes import GaussianNB


def normalize_name(name: str) -> str:
    return name.lower().replace(" ", "").replace("-", "").replace("_", "")


_CLASSIFICATION_MAP: Dict[str, Type] = {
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
}

_REGRESSION_MAP: Dict[str, Type] = {
    "linearregression": LinearRegression,
    "randomforestregressor": RandomForestRegressor,
    "randomforest": RandomForestRegressor,
    "decisiontreeregressor": DecisionTreeRegressor,
    "decisiontree": DecisionTreeRegressor,
    "gradientboostingregressor": GradientBoostingRegressor,
    "gradientboosting": GradientBoostingRegressor,
    "svr": SVR,
    "supportvectorregressor": SVR,
    "kneighborsregressor": KNeighborsRegressor,
    "knn": KNeighborsRegressor,
    "ridge": Ridge,
    "lasso": Lasso,
    "elasticnet": ElasticNet,
}


def get_model_class(problem_type: str, algorithm: str) -> Type:
    norm_prob = problem_type.lower()
    norm_alg = normalize_name(algorithm)

    if norm_prob == "classification":
        if norm_alg in _CLASSIFICATION_MAP:
            return _CLASSIFICATION_MAP[norm_alg]
    elif norm_prob == "regression":
        if norm_alg in _REGRESSION_MAP:
            return _REGRESSION_MAP[norm_alg]
    else:
        raise ValueError(f"Unsupported problem_type '{problem_type}'. Must be 'classification' or 'regression'.")

    raise ValueError(f"Unsupported algorithm '{algorithm}' for problem type '{problem_type}'.")


def create_model(model_cls: Type, hyperparams: Optional[Dict[str, Any]] = None):
    params: Dict[str, Any] = {"random_state": 42}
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
        try:
            return model_cls(**params)
        except TypeError as e:
            raise ValueError(f"Invalid parameters for {model_cls.__name__}: {e}")
