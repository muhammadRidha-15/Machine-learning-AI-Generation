import os
import uuid
import time
import joblib
import numpy as np
import pandas as pd
from typing import Dict, Any, Optional, Type, List, Tuple, cast

from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler, OneHotEncoder, LabelEncoder
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.svm import SVC
from sklearn.neighbors import KNeighborsClassifier
from sklearn.neural_network import MLPClassifier

from core.profiling import read_csv_robust, _is_text_column
from core.algorithm_registry import get_model_class, create_model
from core.trainer_export import generate_standalone_pipeline_code
from core.trainer_diagnostics import (
    generate_quality_warnings, extract_feature_importances, get_clean_feature_names,
    compute_evaluation_metrics,
)
from core.trainer_cv import compare_and_train_models, DEFAULT_CANDIDATES
from core import task_types

SCALE_SENSITIVE_MODELS = (
    LogisticRegression, SVC, KNeighborsClassifier, MLPClassifier,
)

DEFAULT_TEXT_MAX_FEATURES = 2000
MAX_TEXT_MAX_FEATURES = 5000

# scikit-learn hanya mengenal "english" sebagai stopword bawaan; daftar Bahasa
# Indonesia disimpan lokal agar tidak bergantung pada paket eksternal.
INDONESIAN_STOPWORDS: Tuple[str, ...] = (
    "ada", "adalah", "adanya", "adapun", "agar", "akan", "aku", "amat", "anda",
    "antara", "apa", "apabila", "apakah", "apalagi", "atas", "atau", "awal",
    "bagai", "bagaimana", "bagi", "bagian", "bahkan", "bahwa", "baik", "banyak",
    "baru", "bawah", "beberapa", "begini", "begitu", "belakang", "belum", "benar",
    "berada", "berakhir", "berapa", "berarti", "beri", "berikan", "berikut",
    "berikutnya", "berkata", "bermacam", "bersama", "bertanya", "berupa", "besar",
    "betul", "biasa", "biasanya", "bila", "bisa", "boleh", "buat", "bukan",
    "cara", "cukup", "cuma", "dahulu", "dalam", "dan", "dapat", "dari",
    "daripada", "datang", "dekat", "demi", "demikian", "dengan", "depan", "di",
    "dia", "diantara", "diberi", "diberikan", "dibuat", "digunakan", "dijawab",
    "dijelaskan", "dikatakan", "dikerjakan", "diketahui", "dilakukan", "dilihat",
    "dimaksud", "dimaksudkan", "diminta", "dimulai", "dini", "dipastikan",
    "diperkirakan", "diperlukan", "diri", "dirinya", "disampaikan", "disebut",
    "disebutkan", "disini", "ditambahkan", "ditanya", "ditanyakan", "ditegaskan",
    "ditujukan", "ditunjukkan", "dituturkan", "diucapkan", "diungkapkan", "dua",
    "dulu", "empat", "entah", "guna", "gunakan", "hal", "hampir", "hanya",
    "hari", "harus", "harusnya", "hendak", "hingga", "ia", "ialah", "ibu",
    "ikut", "ingat", "ingin", "ini", "itu", "jadi", "jadilah", "jadinya",
    "jangan", "jauh", "jawab", "jawaban", "jelas", "jelaskan", "jika", "juga",
    "jumlah", "justru", "kala", "kalau", "kalian", "kami", "kamu", "kan",
    "kapan", "karena", "karenanya", "kasus", "kata", "katakan", "katanya", "ke",
    "keadaan", "kebetulan", "kecil", "kedua", "keduanya", "keinginan", "kelamaan",
    "kelihatan", "keluar", "kembali", "kemudian", "kemungkinan", "kenapa",
    "kepada", "kepadanya", "keseluruhan", "ketika", "khususnya", "kini", "kira",
    "kiranya", "kita", "kok", "kurang", "lagi", "lain", "lainnya", "lalu",
    "lama", "lamanya", "lanjut", "lebih", "lewat", "lima", "luar", "macam",
    "maka", "makin", "malah", "mampu", "mana", "manakala", "masa", "masalah",
    "masih", "masing", "mau", "maupun", "melainkan", "melakukan", "melalui",
    "melihat", "memang", "memastikan", "memberi", "memberikan", "membuat",
    "memerlukan", "meminta", "memisalkan", "memperkirakan", "mempersiapkan",
    "memproses", "memulai", "memungkinkan", "menambahkan", "menandaskan",
    "menanti", "menantikan", "menanya", "menanyakan", "mendapat", "mendapatkan",
    "mendatang", "mendatangkan", "menegaskan", "mengakhiri", "mengapa",
    "mengatakan", "mengenai", "mengerjakan", "mengetahui", "menggunakan",
    "menghendaki", "mengingat", "menginginkan", "mengira", "mengucapkan",
    "mengungkapkan", "menjadi", "menjawab", "menjelaskan", "menuju", "menunjuk",
    "menunjukkan", "menurut", "menuturkan", "menyampaikan", "menyangkut",
    "menyatakan", "menyebutkan", "menyeluruh", "menyiapkan", "merasa", "mereka",
    "merupakan", "meski", "meskipun", "meyakini", "minta", "mirip", "misal",
    "misalkan", "misalnya", "mula", "mulai", "mulanya", "mungkin", "nah",
    "namun", "nanti", "nantinya", "nyaris", "nyatanya", "oleh", "pada",
    "padahal", "padanya", "paling", "panjang", "pantas", "para", "pasti",
    "penting", "pentingnya", "perlu", "pernah", "persoalan", "pertama",
    "pertanyaan", "pihak", "pula", "pun", "punya", "rasa", "rasanya", "rupa",
    "rupanya", "saat", "saja", "saling", "sama", "sambil", "sampai",
    "sampaikan", "sana", "sangat", "satu", "saya", "sebab", "sebabnya",
    "sebagai", "sebagaimana", "sebagainya", "sebagian", "sebaiknya",
    "sebaliknya", "sebanyak", "sebelum", "sebelumnya", "sebenarnya", "seberapa",
    "sebesar", "sebuah", "sebut", "secara", "sedang", "sedangkan", "sedemikian",
    "sedikit", "segala", "segalanya", "segera", "seharusnya", "sehingga",
    "sejak", "sejauh", "sejumlah", "sekadar", "sekali", "sekalian",
    "sekaligus", "sekalipun", "sekarang", "sekitar", "selain", "selaku",
    "selalu", "selama", "selanjutnya", "seluruh", "seluruhnya", "semacam",
    "semakin", "semasa", "semata", "sementara", "sempat", "semua", "semuanya",
    "semula", "sendiri", "sendirian", "seolah", "seorang", "sepanjang",
    "seperti", "sepertinya", "sering", "serta", "serupa", "sesaat", "sesama",
    "sesuatu", "sesudah", "setelah", "setempat", "setengah", "seterusnya",
    "setiap", "setidaknya", "setinggi", "sewaktu", "siap", "siapa", "sini",
    "soal", "suatu", "sudah", "supaya", "tadi", "tahu", "tahun", "tak",
    "tambah", "tampak", "tanpa", "tanya", "tapi", "telah", "tempat", "tengah",
    "tentang", "tentu", "tepat", "terakhir", "terasa", "terbanyak",
    "terdahulu", "terdapat", "terdiri", "terhadap", "terjadi", "terkira",
    "terlalu", "terlebih", "terlihat", "termasuk", "ternyata", "tersebut",
    "tertentu", "terus", "terutama", "tetap", "tetapi", "tiap", "tiba",
    "tidak", "tiga", "tinggi", "tunjuk", "turut", "tutur", "ucap", "ujar",
    "umum", "umumnya", "ungkap", "untuk", "usah", "usai", "wah", "walau",
    "walaupun", "waktu", "ya", "yaitu", "yakin", "yakni", "yang",
)


def is_scale_sensitive(model_cls: Type) -> bool:
    try:
        return issubclass(model_cls, SCALE_SENSITIVE_MODELS)
    except TypeError:
        return False


def _resolve_text_params(text_params: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Validate free-text TF-IDF params and return TfidfVectorizer kwargs."""
    params = text_params or {}

    max_features = params.get("max_features", DEFAULT_TEXT_MAX_FEATURES)
    try:
        max_features = int(max_features)
    except (TypeError, ValueError):
        raise ValueError("max_features harus berupa bilangan bulat.")
    if max_features < 1 or max_features > MAX_TEXT_MAX_FEATURES:
        raise ValueError(
            f"max_features harus di antara 1 dan {MAX_TEXT_MAX_FEATURES} (diterima: {max_features})."
        )

    try:
        ngram_min = int(params.get("ngram_min", 1))
        ngram_max = int(params.get("ngram_max", 1))
    except (TypeError, ValueError):
        raise ValueError("ngram_min dan ngram_max harus berupa bilangan bulat.")
    if not 1 <= ngram_min <= ngram_max <= 3:
        raise ValueError("ngram_min/ngram_max harus memenuhi 1 <= ngram_min <= ngram_max <= 3.")

    try:
        min_df = int(params.get("min_df", 1))
    except (TypeError, ValueError):
        raise ValueError("min_df harus berupa bilangan bulat.")
    if min_df < 1:
        raise ValueError("min_df harus >= 1.")

    lowercase = params.get("lowercase", True)
    if not isinstance(lowercase, bool):
        raise ValueError("lowercase harus berupa boolean.")

    raw_stop_words = params.get("stop_words")
    if raw_stop_words is None:
        stop_words: Any = None
    elif isinstance(raw_stop_words, str):
        normalized = raw_stop_words.strip().lower()
        if normalized in ("", "none"):
            stop_words = None
        elif normalized == "english":
            stop_words = "english"
        elif normalized == "indonesian":
            stop_words = list(INDONESIAN_STOPWORDS)
        else:
            raise ValueError(
                "stop_words hanya mendukung None, 'none', 'english', atau 'indonesian'."
            )
    elif isinstance(raw_stop_words, (list, tuple, set)):
        stop_words = [str(word) for word in raw_stop_words]
    else:
        raise ValueError("stop_words harus berupa None, string, atau daftar kata.")

    return {
        "max_features": max_features,
        "ngram_range": (ngram_min, ngram_max),
        "min_df": min_df,
        "lowercase": lowercase,
        "stop_words": stop_words,
    }


def _split_feature_columns(
    X_train: pd.DataFrame,
    text_columns: Optional[List[str]] = None,
) -> Tuple[List[str], List[str], List[str]]:
    """Split feature columns into numeric, free-text, and categorical groups."""
    numeric_cols = [c for c in X_train.columns if pd.api.types.is_numeric_dtype(X_train[c])]
    if text_columns is None:
        text_cols = [
            c for c in X_train.columns
            if c not in numeric_cols and _is_text_column(str(c), X_train[c])[0]
        ]
    else:
        requested = {str(c) for c in text_columns}
        text_cols = [
            c for c in X_train.columns
            if c not in numeric_cols and str(c) in requested
        ]
    text_col_set = set(text_cols)
    categorical_cols = [
        c for c in X_train.columns
        if c not in numeric_cols and c not in text_col_set
    ]
    return numeric_cols, text_cols, categorical_cols


def _build_preprocessor(
    numeric_cols: List[str],
    categorical_cols: List[str],
    model_cls: Type,
    text_cols: Optional[List[str]] = None,
    text_params: Optional[Dict[str, Any]] = None,
) -> ColumnTransformer:
    text_cols = text_cols or []
    transformers: List[Tuple[str, Any, List[str]]] = []
    if numeric_cols:
        num_steps: List[Tuple[str, Any]] = [("imputer", SimpleImputer(strategy="median"))]
        if is_scale_sensitive(model_cls):
            num_steps.append(("scaler", StandardScaler()))
        transformers.append(("num", Pipeline(steps=num_steps), numeric_cols))
    if categorical_cols:
        cat_steps: List[Tuple[str, Any]] = [
            ("imputer", SimpleImputer(strategy="constant", fill_value="Missing")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
        transformers.append(("cat", Pipeline(steps=cat_steps), categorical_cols))
    if text_cols:
        vectorizer_params = _resolve_text_params(text_params)
        for col in text_cols:
            # Selector string (bukan list) supaya TfidfVectorizer menerima Series
            # 1D string per baris, bukan nama kolom sebagai satu dokumen.
            transformers.append((f"text_{col}", TfidfVectorizer(**vectorizer_params), col))
    if not transformers:
        raise ValueError("No feature columns available for model training.")
    # ponytail: TF-IDF output dibuat dense agar GaussianNB/GradientBoosting ikut
    # jalan; aman karena max_features <= 5000. Upgrade: sparse_threshold per
    # model + estimator penerima sparse bila dataset teks membesar.
    sparse_threshold = 0.0 if text_cols else 0.3
    return ColumnTransformer(
        transformers=transformers,
        remainder="drop",
        sparse_threshold=sparse_threshold,
    )


def _save_artifact(artifact: Dict[str, Any], task_id: Optional[str]) -> Tuple[str, str]:
    model_id = f"model_{task_id or uuid.uuid4().hex[:10]}"
    models_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))
    os.makedirs(models_dir, exist_ok=True)
    model_path = os.path.join(models_dir, f"{model_id}.joblib")
    joblib.dump(artifact, model_path)
    return model_id, model_path


def train_model(
    csv_path: str,
    target_column: Optional[str] = None,
    problem_type: str = "classification",
    algorithm: str = "Random Forest",
    test_size: float = 0.2,
    cv_folds: int = 5,
    hyperparams: Optional[Dict[str, Any]] = None,
    task_id: Optional[str] = None,
    text_columns: Optional[List[str]] = None,
    text_params: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Train machine learning model on dataset and return metrics & model metadata."""
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    df = read_csv_robust(csv_path)
    if len(df) < 4:
        raise ValueError("Dataset must contain at least 4 valid samples for training.")

    task_types.ensure_classification(problem_type)
    model_cls = get_model_class(problem_type, algorithm)

    if text_params:
        _resolve_text_params(text_params)

    if not target_column or target_column not in df.columns:
        raise ValueError(f"Target column '{target_column}' not found in dataset. Available: {list(df.columns)}")

    df = df.dropna(subset=[target_column]).copy()
    if len(df) < 4:
        raise ValueError("Dataset must contain at least 4 valid samples for training.")

    y_raw = df[target_column]
    drop_cols = [c for c in df.columns if c == target_column or c == "split_set" or c.lower() == "id" or c.lower().endswith("_id")]
    X = df.drop(columns=drop_cols)

    label_encoder = LabelEncoder()
    y: np.ndarray = np.asarray(label_encoder.fit_transform(y_raw.astype(str)))

    if X.shape[1] == 0:
        raise ValueError("No feature columns available for model training.")

    for col in X.columns:
        if not pd.api.types.is_numeric_dtype(X[col]):
            X[col] = X[col].apply(lambda v: str(v) if pd.notna(v) else np.nan)

    test_size = test_size if 0.0 < test_size < 1.0 else 0.2
    stratify = y if (len(np.unique(y)) > 1 and int(np.min(np.unique(y, return_counts=True)[1])) >= 2) else None

    X_train, X_test, y_train, y_test = cast(
        Tuple[pd.DataFrame, pd.DataFrame, np.ndarray, np.ndarray],
        train_test_split(X, y, test_size=test_size, random_state=42, stratify=stratify),
    )
    numeric_cols, text_cols, categorical_cols = _split_feature_columns(X_train, text_columns)
    for col in text_cols:
        # Stateless per baris: tanpa fit, jadi tidak ada leakage lintas train/test.
        X_train[col] = X_train[col].fillna("")
        X_test[col] = X_test[col].fillna("")

    preprocessor = _build_preprocessor(
        numeric_cols, categorical_cols, model_cls,
        text_cols=text_cols, text_params=text_params,
    )
    model = create_model(model_cls, hyperparams)
    pipeline = Pipeline(steps=[("preprocessor", preprocessor), ("model", model)])

    start_time = time.time()
    pipeline.fit(X_train, y_train)
    preds = pipeline.predict(X_test)
    duration_ms = int((time.time() - start_time) * 1000)

    feature_names = get_clean_feature_names(pipeline.named_steps["preprocessor"]) or list(X.columns)
    imp_names, imp_values = extract_feature_importances(pipeline, feature_names, X_test, y_test)
    metrics, cm, roc_auc = compute_evaluation_metrics(
        pipeline=pipeline, X_test=X_test, y_test=y_test, preds=preds,
    )
    warnings = generate_quality_warnings(
        X=X, y=y, y_test=y_test, metrics=metrics,
    )
    export_script = generate_standalone_pipeline_code(
        pipeline=pipeline, target_column=target_column,
        numeric_cols=numeric_cols, categorical_cols=categorical_cols,
        test_size=test_size, label_encoder=label_encoder, text_cols=text_cols,
    )
    raw_model = pipeline.named_steps.get("model", model)
    model_id, model_path = _save_artifact({
        "pipeline": pipeline, "model": pipeline, "raw_model": raw_model, "label_encoder": label_encoder,
        "feature_names": feature_names, "importances": imp_values, "target_column": target_column,
        "problem_type": problem_type, "algorithm": algorithm, "metrics": metrics,
    }, task_id)

    return {
        "success": True, "status": "success",
        "stdout": f"Model {algorithm} ({problem_type}) berhasil dilatih pada target '{target_column}'.",
        "stderr": "", "execution_time_ms": duration_ms, "model_id": model_id, "model_path": model_path,
        "metrics": metrics, "feature_names": imp_names if imp_names else feature_names,
        "importances": imp_values, "target_column": target_column, "problem_type": problem_type,
        "algorithm": algorithm,
        "cm": cm, "confusion_matrix": cm, "roc_auc": roc_auc, "warnings": warnings, "export_script": export_script,
    }


__all__ = [
    "SCALE_SENSITIVE_MODELS", "DEFAULT_CANDIDATES",
    "DEFAULT_TEXT_MAX_FEATURES", "MAX_TEXT_MAX_FEATURES", "INDONESIAN_STOPWORDS",
    "is_scale_sensitive", "_build_preprocessor", "_resolve_text_params",
    "_split_feature_columns",
    "train_model", "compare_and_train_models",
    "generate_quality_warnings", "extract_feature_importances", "get_clean_feature_names",
    "generate_standalone_pipeline_code",
]
