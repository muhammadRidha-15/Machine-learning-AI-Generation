from typing import Dict, Any, Optional, Type, List
import inspect

from sklearn.linear_model import LogisticRegression, LinearRegression, Ridge, Lasso, ElasticNet
from sklearn.ensemble import (
    RandomForestClassifier, GradientBoostingClassifier, AdaBoostClassifier, ExtraTreesClassifier,
    RandomForestRegressor, GradientBoostingRegressor, IsolationForest
)
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor
from sklearn.svm import SVC, SVR
from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor
from sklearn.naive_bayes import GaussianNB
from sklearn.cluster import KMeans, MiniBatchKMeans, DBSCAN, AgglomerativeClustering
from sklearn.mixture import GaussianMixture
from sklearn.neural_network import MLPClassifier, MLPRegressor

# Optional 3rd-party libraries
try:
    from xgboost import XGBClassifier, XGBRegressor
except ImportError:
    XGBClassifier = None
    XGBRegressor = None

try:
    from lightgbm import LGBMClassifier, LGBMRegressor
except ImportError:
    LGBMClassifier = None
    LGBMRegressor = None

try:
    from catboost import CatBoostClassifier, CatBoostRegressor
except ImportError:
    CatBoostClassifier = None
    CatBoostRegressor = None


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

_REGRESSION_MAP: Dict[str, Optional[Type]] = {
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
    "xgbregressor": XGBRegressor,
    "xgboostregressor": XGBRegressor,
    "xgboost": XGBRegressor,
    "xgboostlightgbm": XGBRegressor,
    "lgbmregressor": LGBMRegressor,
    "lightgbmregressor": LGBMRegressor,
    "lightgbm": LGBMRegressor,
    "catboostregressor": CatBoostRegressor,
    "catboost": CatBoostRegressor,
}

_CLUSTERING_MAP: Dict[str, Optional[Type]] = {
    "kmeans": KMeans,
    "kmeansclustering": KMeans,
    "minibatchkmeans": MiniBatchKMeans,
    "dbscan": DBSCAN,
    "dbscanclustering": DBSCAN,
    "gaussianmixture": GaussianMixture,
    "gmm": GaussianMixture,
    "agglomerativeclustering": AgglomerativeClustering,
    "hierarchicalclustering": AgglomerativeClustering,
    "hierarchical": AgglomerativeClustering,
}

_ANOMALY_MAP: Dict[str, Optional[Type]] = {
    "isolationforest": IsolationForest,
    "isolationforestanomaly": IsolationForest,
}

_DEEP_LEARNING_MAP: Dict[str, Optional[Type]] = {
    "mlpclassifier": MLPClassifier,
    "mlp": MLPClassifier,
    "mlpneuralnetwork": MLPClassifier,
    "neuralnetwork": MLPClassifier,
    "mlpregressor": MLPRegressor,
}


def get_model_class(problem_type: str, algorithm: str) -> Type:
    norm_prob = (problem_type or "").lower()
    norm_alg = normalize_name(algorithm)

    maps_to_search = []
    if norm_prob in ("clustering", "unsupervised"):
        maps_to_search = [_CLUSTERING_MAP, _ANOMALY_MAP]
    elif norm_prob in ("anomaly_detection", "anomaly"):
        maps_to_search = [_ANOMALY_MAP, _CLUSTERING_MAP]
    elif norm_prob == "classification":
        maps_to_search = [_CLASSIFICATION_MAP, _DEEP_LEARNING_MAP]
    elif norm_prob == "regression":
        maps_to_search = [_REGRESSION_MAP, _DEEP_LEARNING_MAP]

    for m in maps_to_search:
        val = m.get(norm_alg)
        if val is not None:
            return val

    # Global fallback across all maps if problem_type mismatched or unspecified
    all_maps = [_CLUSTERING_MAP, _ANOMALY_MAP, _CLASSIFICATION_MAP, _REGRESSION_MAP, _DEEP_LEARNING_MAP]
    for m in all_maps:
        val = m.get(norm_alg)
        if val is not None:
            return val

    raise ValueError(f"Unsupported algorithm '{algorithm}' for problem type '{problem_type}'.")


def get_search_space(algorithm_name: str) -> Dict[str, List[Any]]:
    """Return RandomizedSearchCV parameter distributions with 'model__' prefix."""
    norm = normalize_name(algorithm_name)

    if "randomforest" in norm:
        return {
            "model__n_estimators": [50, 100, 200],
            "model__max_depth": [None, 5, 10, 20],
            "model__min_samples_split": [2, 5, 10],
            "model__min_samples_leaf": [1, 2, 4],
        }
    elif "gradientboosting" in norm or "xgb" in norm or "lgbm" in norm or "catboost" in norm:
        return {
            "model__n_estimators": [50, 100, 150],
            "model__learning_rate": [0.01, 0.05, 0.1, 0.2],
            "model__max_depth": [3, 5, 7],
            "model__subsample": [0.8, 1.0],
        }
    elif "decisiontree" in norm:
        return {
            "model__max_depth": [None, 3, 5, 10],
            "model__min_samples_split": [2, 5, 10],
            "model__min_samples_leaf": [1, 2, 4],
        }
    elif "logistic" in norm:
        return {
            "model__C": [0.01, 0.1, 1.0, 10.0, 50.0],
            "model__max_iter": [1000],
        }
    elif "ridge" in norm or "lasso" in norm:
        return {
            "model__alpha": [0.01, 0.1, 1.0, 10.0, 100.0],
        }
    elif "elasticnet" in norm:
        return {
            "model__alpha": [0.01, 0.1, 1.0, 10.0],
            "model__l1_ratio": [0.2, 0.5, 0.8],
        }
    elif "svc" in norm or "svr" in norm or "svm" in norm:
        return {
            "model__C": [0.1, 1.0, 10.0],
            "model__gamma": ["scale", "auto", 0.01, 0.1],
        }
    elif "kneighbor" in norm or "knn" in norm:
        return {
            "model__n_neighbors": [3, 5, 7, 9, 11],
            "model__weights": ["uniform", "distance"],
        }
    elif "mlp" in norm or "neuralnetwork" in norm:
        return {
            "model__hidden_layer_sizes": [(50,), (100,), (50, 50)],
            "model__alpha": [0.0001, 0.001, 0.01],
        }
    return {}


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
        try:
            return model_cls(**params)
        except TypeError as e:
            raise ValueError(f"Invalid parameters for {model_cls.__name__}: {e}")
