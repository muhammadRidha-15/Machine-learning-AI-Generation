from typing import Any, Optional, List, Tuple
from sklearn.pipeline import Pipeline
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import LabelEncoder
from core.algorithm_registry import get_model_import_info


def _format_python_value(val: Any) -> str:
    if val is None:
        return "None"
    if isinstance(val, bool):
        return "True" if val else "False"
    if isinstance(val, (int, float, str)):
        return repr(val)
    if isinstance(val, type):
        if getattr(val, "__module__", "").startswith("numpy"):
            return f"np.{val.__name__}"
        return val.__name__
    if callable(val) and hasattr(val, "__name__"):
        return val.__name__
    if isinstance(val, (list, tuple)):
        inner = ", ".join(_format_python_value(v) for v in val)
        return f"({inner},)" if (isinstance(val, tuple) and len(val) == 1) else (f"({inner})" if isinstance(val, tuple) else f"[{inner}]")
    if isinstance(val, dict):
        inner = ", ".join(f"{repr(k)}: {_format_python_value(v)}" for k, v in val.items())
        return "{" + inner + "}"
    return repr(val)


def _format_transformer_init(step_obj: Any) -> Tuple[str, str, str]:
    cls = type(step_obj)
    cls_name = cls.__name__
    mod = cls.__module__

    if mod.startswith("sklearn."):
        parts = mod.split(".")
        if len(parts) >= 3 and parts[2].startswith("_"):
            mod = f"{parts[0]}.{parts[1]}"

    import_line = f"from {mod} import {cls_name}"

    if cls_name == "SimpleImputer":
        strategy = getattr(step_obj, "strategy", "median")
        fill_val = getattr(step_obj, "fill_value", None)
        init_args = f"strategy={repr(strategy)}, fill_value={repr(fill_val)}" if (strategy == "constant" and fill_val is not None) else f"strategy={repr(strategy)}"
    elif cls_name == "OneHotEncoder":
        init_args = "handle_unknown='ignore', sparse_output=False"
    elif cls_name in ("StandardScaler", "RobustScaler", "MinMaxScaler"):
        init_args = ""
    else:
        params = step_obj.get_params()
        init_args = ", ".join(f"{k}={_format_python_value(v)}" for k, v in sorted(params.items()))

    return import_line, cls_name, init_args


def generate_standalone_pipeline_code(
    pipeline: Pipeline,
    target_column: str,
    numeric_cols: List[str],
    categorical_cols: List[str],
    test_size: float = 0.2,
    label_encoder: Optional[LabelEncoder] = None,
    text_cols: Optional[List[str]] = None,
) -> str:
    raw_model = pipeline.named_steps.get("model")
    if raw_model is None:
        return ""

    text_cols = list(text_cols or [])
    # Kolom teks tidak boleh ikut One-Hot; TF-IDF menangani kolom tersebut.
    categorical_cols = [c for c in categorical_cols if c not in text_cols]

    model_module, model_class_name = get_model_import_info(raw_model)
    model_params = raw_model.get_params()
    model_params_str = ", ".join(f"{k}={_format_python_value(v)}" for k, v in sorted(model_params.items()))

    preprocessor = pipeline.named_steps.get("preprocessor")
    num_steps_code, cat_steps_code, extra_imports = [], [], set()
    text_transformer_code: List[str] = []

    if preprocessor is not None and hasattr(preprocessor, "transformers"):
        for name, transformer, columns in preprocessor.transformers:
            if name == "remainder":
                continue
            if isinstance(transformer, Pipeline):
                for step_name, step_obj in transformer.steps:
                    imp_line, cls_name, init_args = _format_transformer_init(step_obj)
                    extra_imports.add(imp_line)
                    step_line = f'("{step_name}", {cls_name}({init_args}))'
                    if name == "num":
                        num_steps_code.append(step_line)
                    elif name == "cat":
                        cat_steps_code.append(step_line)
            elif isinstance(transformer, TfidfVectorizer):
                imp_line, cls_name, init_args = _format_transformer_init(transformer)
                extra_imports.add(imp_line)
                col_names = list(columns) if not isinstance(columns, str) else [columns]
                for col in col_names:
                    text_transformer_code.append(
                        f'    transformers.append(("text_{col}", {cls_name}({init_args}), {col!r}))'
                    )

    extra_imports.add(f"from {model_module} import {model_class_name}")
    imports_block = "\n".join(sorted(extra_imports))

    num_pipeline_code = f"""
    if numeric_cols:
        num_pipeline = Pipeline([
            {",\n            ".join(num_steps_code)},
        ])
        transformers.append(("num", num_pipeline, numeric_cols))
""" if num_steps_code else ""

    cat_pipeline_code = f"""
    if categorical_cols:
        cat_pipeline = Pipeline([
            {",\n            ".join(cat_steps_code)},
        ])
        transformers.append(("cat", cat_pipeline, categorical_cols))
""" if cat_steps_code else ""

    text_cols_code = "\n".join(text_transformer_code)
    text_setup_block = ""
    if text_cols:
        text_setup_block = f"""    text_cols = {repr(text_cols)}
    for col in text_cols:
        if col in X.columns:
            X[col] = _fill_nulls_with_empty(X[col])
"""

    sparse_threshold = float(getattr(preprocessor, "sparse_threshold", 0.3))

    metrics_imports = "from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score"
    metrics_block = """    print(f"Accuracy  : {accuracy_score(y_test, preds):.4f}")
    print(f"Precision : {precision_score(y_test, preds, average='weighted', zero_division=0):.4f}")
    print(f"Recall    : {recall_score(y_test, preds, average='weighted', zero_division=0):.4f}")
    print(f"F1-Score  : {f1_score(y_test, preds, average='weighted', zero_division=0):.4f}")"""

    label_encode_block = """
    from sklearn.preprocessing import LabelEncoder
    le = LabelEncoder()
    y = le.fit_transform(y.astype(str))
""" if label_encoder is not None else ""

    stratify_line = "stratify=y"

    text_null_fill_helper = ""
    if text_cols:
        text_null_fill_helper = '''def _fill_nulls_with_empty(series):
    """Replace nulls with "" without breaking categorical columns."""
    if isinstance(series.dtype, pd.CategoricalDtype) and "" not in series.cat.categories:
        series = series.cat.add_categories([""])
    return series.fillna("")


'''

    return f'''"""
Machine Learning Pipeline Script
Generated by MLFlow Studio — Reproducible & Self-Contained.
"""
import numpy as np
import pandas as pd
import joblib

from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
{imports_block}
{metrics_imports}


{text_null_fill_helper}def run_pipeline(csv_path: str = "dataset.csv"):
    df = pd.read_csv(csv_path)

    target_col = "{target_column}"
    df = df.dropna(subset=[target_col]).copy()

    exclude_cols = [target_col] + [c for c in df.columns if c.lower() == "id" or c.lower().endswith("_id")]
    X = df.drop(columns=[c for c in exclude_cols if c in df.columns])
    y = df[target_col]
{label_encode_block}
{text_setup_block}    numeric_cols = {repr(numeric_cols)}
    categorical_cols = {repr(categorical_cols)}

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size={test_size}, random_state=42, {stratify_line}
    )

    transformers = []
{num_pipeline_code}{cat_pipeline_code}{text_cols_code}
    preprocessor = ColumnTransformer(transformers=transformers, remainder="drop", sparse_threshold={sparse_threshold})

    model = {model_class_name}({model_params_str})
    pipeline = Pipeline([
        ("preprocessor", preprocessor),
        ("model", model),
    ])

    pipeline.fit(X_train, y_train)

    preds = pipeline.predict(X_test)

{metrics_block}

    joblib.dump(pipeline, "trained_pipeline.joblib")
    print("Pipeline disimpan ke 'trained_pipeline.joblib'")

    return pipeline


if __name__ == "__main__":
    run_pipeline()
'''.strip()
