"""Step-level guardrails for generated pipeline scripts.

The AST validator in `utils.validator` only enforces sandbox safety. These checks
enforce step contracts that must hold before execution: `text_vectorization`
fits on training rows only (TICK-948) and `encoding` target/frequency maps fit
on training rows only (TICK-964).
"""

import ast
from typing import List, Set

MAX_TEXT_MAX_FEATURES = 5000
MIN_TEXT_MAX_FEATURES = 100
TEXT_VECTORIZERS = {"TfidfVectorizer", "CountVectorizer"}
VECTORIZER_FIT_CALLS = {"fit", "fit_transform"}
VECTORIZER_FIT_DOC_KEYWORDS = {"raw_documents", "X", "documents"}
TRAIN_MASK_STRING = "split_set"
ENCODING_STEP_TYPES = {"encoding", "categorical_encoding"}
GROUPBY_AGGREGATES = {
    "mean", "median", "sum", "std", "var", "min", "max", "count", "size",
    "nunique", "agg", "aggregate", "transform", "apply",
}
FREQ_NAME_HINTS = ("freq", "ratio", "proportion", "share", "percent", "pct")
FULL_DATA_NAMES = {"df", "X"}


def _call_name(node: ast.Call) -> str | None:
    func = node.func
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return None


def _string_is_train_gate(value: object) -> bool:
    return isinstance(value, str) and (
        value == TRAIN_MASK_STRING
        or (TRAIN_MASK_STRING in value and "train" in value.lower())
    )


def _subtree_mentions_split_set(node: ast.AST) -> bool:
    return any(
        isinstance(sub, ast.Constant) and _string_is_train_gate(sub.value)
        for sub in ast.walk(node)
    )


def _scan_assignments(tree: ast.AST) -> tuple[Set[str], Set[str]]:
    """Return (vectorizer variables, train-mask variables) from simple assignments."""
    vectorizer_vars: Set[str] = set()
    mask_vars: Set[str] = set()
    for node in ast.walk(tree):
        if not isinstance(node, ast.Assign) or len(node.targets) != 1:
            continue
        target = node.targets[0]
        if not isinstance(target, ast.Name):
            continue
        value = node.value
        if isinstance(value, ast.Call) and _call_name(value) in TEXT_VECTORIZERS:
            vectorizer_vars.add(target.id)
        elif _subtree_mentions_split_set(value):
            mask_vars.add(target.id)
    return vectorizer_vars, mask_vars


def _is_train_gated(node: ast.AST, mask_vars: Set[str]) -> bool:
    for sub in ast.walk(node):
        if isinstance(sub, ast.Constant) and _string_is_train_gate(sub.value):
            return True
        if isinstance(sub, ast.Name) and (sub.id in mask_vars or "train" in sub.id.lower()):
            return True
        if isinstance(sub, ast.Attribute) and "train" in sub.attr.lower():
            return True
    return False


def _extract_int_literal(node: ast.AST) -> int | None:
    """Integer literal from `N` or `-N` (parsed as `UnaryOp(USub, Constant)`)."""
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub) and isinstance(node.operand, ast.Constant):
        value = node.operand.value
        return None if isinstance(value, bool) or not isinstance(value, int) else -value
    if isinstance(node, ast.Constant):
        value = node.value
        return None if isinstance(value, bool) or not isinstance(value, int) else value
    return None


def _max_features_reasons(tree: ast.AST) -> List[str]:
    reasons: List[str] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or _call_name(node) not in TEXT_VECTORIZERS:
            continue
        keyword = next((kw for kw in node.keywords if kw.arg == "max_features"), None)
        if keyword is None:
            reasons.append(
                f"{_call_name(node)} tanpa max_features (baris {node.lineno}); default sklearn "
                f"tanpa batas fitur, gunakan 100-{MAX_TEXT_MAX_FEATURES}."
            )
            continue
        value = _extract_int_literal(keyword.value)
        if value is None and isinstance(keyword.value, ast.Constant):
            reasons.append(
                f"max_features={ast.unparse(keyword.value)} tidak valid (baris {node.lineno}); "
                f"gunakan 100-{MAX_TEXT_MAX_FEATURES}."
            )
        elif value is not None and not MIN_TEXT_MAX_FEATURES <= value <= MAX_TEXT_MAX_FEATURES:
            reasons.append(
                f"max_features={value} di luar batas (baris {node.lineno}); "
                f"gunakan {MIN_TEXT_MAX_FEATURES}-{MAX_TEXT_MAX_FEATURES}."
            )
    return reasons


def _mentions_full_data(node: ast.AST, full_names: Set[str]) -> bool:
    return any(isinstance(sub, ast.Name) and sub.id in full_names for sub in ast.walk(node))


def _full_data_names(tree: ast.AST, mask_vars: Set[str]) -> Set[str]:
    names = set(FULL_DATA_NAMES)
    assignments = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            assignments.append((node.targets[0].id, node.value))
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value is not None:
            assignments.append((node.target.id, node.value))
    changed = True
    while changed:
        changed = False
        for target, value in assignments:
            if target in names or _is_train_gated(value, mask_vars):
                continue
            if _mentions_full_data(value, names):
                names.add(target)
                changed = True
    return names


def _aggregation_after_groupby(call: ast.Call, parents: dict) -> str | None:
    current: ast.AST = call
    while current in parents:
        parent = parents[current]
        if isinstance(parent, ast.Subscript) and parent.value is current:
            current = parent
            continue
        if isinstance(parent, ast.Attribute) and parent.value is current:
            if parent.attr in GROUPBY_AGGREGATES:
                return parent.attr
            current = parent
            continue
        if isinstance(parent, ast.Call) and parent.func is current:
            current = parent
            continue
        break
    return None


def _is_frequency_encoding_call(node: ast.Call, parents: dict) -> bool:
    for keyword in node.keywords:
        if keyword.arg != "normalize":
            continue
        if isinstance(keyword.value, ast.Constant) and keyword.value.value in (False, None, 0):
            break
        return True
    current: ast.AST = node
    while current in parents:
        parent = parents[current]
        if isinstance(parent, ast.BinOp) and isinstance(parent.op, ast.Div):
            return True
        if isinstance(parent, ast.Assign):
            return any(
                isinstance(target, ast.Name)
                and any(hint in target.id.lower() for hint in FREQ_NAME_HINTS)
                for target in parent.targets
            )
        if isinstance(parent, ast.Call) and _call_name(parent) == "map":
            return True
        if isinstance(parent, (ast.Attribute, ast.Subscript)):
            current = parent
            continue
        if isinstance(parent, ast.Call) and parent.func is current:
            current = parent
            continue
        break
    return False


def _encoding_reasons(tree: ast.AST) -> List[str]:
    _, mask_vars = _scan_assignments(tree)
    full_names = _full_data_names(tree, mask_vars)
    parents = {
        child: parent
        for parent in ast.walk(tree)
        for child in ast.iter_child_nodes(parent)
    }
    reasons: List[str] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute):
            continue
        call_name = _call_name(node)
        receiver = node.func.value
        if call_name == "groupby":
            if _is_train_gated(receiver, mask_vars):
                continue
            aggregation = _aggregation_after_groupby(node, parents)
            if aggregation is None:
                continue
            if not (_mentions_full_data(receiver, full_names) or isinstance(receiver, ast.Name)):
                continue
            reasons.append(
                f"Agregasi groupby('{aggregation}') tanpa gerbang train terdeteksi (baris {node.lineno}); "
                "target/frequency encoding wajib dihitung dari data latih saja "
                "('split_set' == 'train', 'X_train', atau 'is_train')."
            )
        elif call_name == "value_counts":
            if _is_train_gated(receiver, mask_vars):
                continue
            if not _is_frequency_encoding_call(node, parents):
                continue
            reasons.append(
                f"Frequency encoding value_counts tanpa gerbang train terdeteksi (baris {node.lineno}); "
                "hitung map hanya dari baris 'split_set' == 'train' (atau 'X_train'/'is_train'), "
                "lalu transform ke seluruh baris dengan fillna(0)."
            )
    return reasons


DATA_LABELING_STEP_TYPES = {"data_labeling", "labeling", "target_labeling", "auto_labeling"}
VALID_LABEL_OPERATORS = {">=", ">", "<=", "<"}
LABELING_HELPER_NAMES = {
    "__mlflow_apply_threshold_labeling",
    "__mlflow_apply_mapping_labeling",
    "__mlflow_apply_keyword_labeling",
    "__mlflow_apply_lexicon_labeling",
    "__mlflow_apply_existing_labels",
}
LABELING_STRING_KEYS = {
    "label_true", "label_false", "fallback_label", "positive_label",
    "negative_label", "neutral_label",
}

def _literal_value(node: ast.AST, env: dict):
    if isinstance(node, ast.Constant):
        return True, node.value
    if isinstance(node, ast.Name) and node.id in env:
        return True, env[node.id]
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        ok, value = _literal_value(node.operand, env)
        if ok and type(value) in (int, float):
            return True, -value if isinstance(node.op, ast.USub) else value
    return False, None

def _labeling_env(tree: ast.AST) -> dict:
    stores: dict[str, int] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
            stores[node.id] = stores.get(node.id, 0) + 1
        elif isinstance(node, ast.arg):
            stores[node.arg] = stores.get(node.arg, 0) + 1
    env = {}
    for statement in getattr(tree, "body", []):
        if isinstance(statement, ast.Assign):
            targets, value_node = statement.targets, statement.value
        elif isinstance(statement, ast.AnnAssign) and statement.value is not None:
            targets, value_node = [statement.target], statement.value
        else:
            continue
        for target in targets:
            if not isinstance(target, ast.Name) or stores.get(target.id) != 1:
                continue
            ok, value = _literal_value(value_node, {})
            if ok:
                env[target.id] = value
    return env

def _data_labeling_reasons(tree: ast.AST) -> List[str]:
    env = _labeling_env(tree)
    reasons: List[str] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        if not isinstance(node.func, ast.Name) or node.func.id not in LABELING_HELPER_NAMES:
            continue
        for keyword in node.keywords:
            if keyword.arg is None:
                continue
            key = "weak_label" if keyword.arg == "label_weak" else keyword.arg
            ok, value = _literal_value(keyword.value, env)
            if key == "operator":
                if not ok or not isinstance(value, str) or value.strip() not in VALID_LABEL_OPERATORS:
                    reasons.append(
                        f"Operator `{value if ok else ast.unparse(keyword.value)}` tidak valid "
                        f"(baris {node.lineno}); gunakan salah satu dari: >=, >, <=, <."
                    )
            elif key == "threshold":
                if (
                    not ok
                    or isinstance(value, bool)
                    or type(value) not in (int, float)
                ):
                    reasons.append(
                        f"threshold `{value if ok else ast.unparse(keyword.value)}` harus berupa "
                        f"angka valid (baris {node.lineno})."
                    )
            elif key in LABELING_STRING_KEYS:
                if not ok or not isinstance(value, str) or not value.strip():
                    reasons.append(
                        f"{key} harus berupa string tidak kosong (baris {node.lineno})."
                    )
    return reasons

def guard_reasons(step_type: str | None, code: str) -> List[str]:
    """Return blocking contract violations for a known step type."""
    normalized = (step_type or "").strip().lower()
    if (
        normalized not in ENCODING_STEP_TYPES
        and normalized not in DATA_LABELING_STEP_TYPES
        and normalized != "text_vectorization"
    ):
        return []
    try:
        tree = ast.parse(code)
    except SyntaxError:
        # The AST validator reports syntax errors; nothing to add here.
        return []
    if normalized in DATA_LABELING_STEP_TYPES:
        return _data_labeling_reasons(tree)
    if normalized in ENCODING_STEP_TYPES:
        return _encoding_reasons(tree)

    vectorizer_vars, mask_vars = _scan_assignments(tree)
    reasons = _max_features_reasons(tree)

    constructor_count = 0
    fit_calls: List[ast.Call] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        call_name = _call_name(node)
        if call_name in TEXT_VECTORIZERS:
            constructor_count += 1
        if call_name not in VECTORIZER_FIT_CALLS or not isinstance(node.func, ast.Attribute):
            continue
        receiver = node.func.value
        is_vectorizer = isinstance(receiver, ast.Name) and receiver.id in vectorizer_vars
        is_vectorizer = is_vectorizer or (
            isinstance(receiver, ast.Call) and _call_name(receiver) in TEXT_VECTORIZERS
        )
        if is_vectorizer:
            fit_calls.append(node)

    if constructor_count == 0:
        reasons.append(
            "Skrip text_vectorization wajib memakai TfidfVectorizer atau CountVectorizer."
        )
        return reasons

    for call in fit_calls:
        documents = call.args[0] if call.args else next(
            (kw.value for kw in call.keywords if kw.arg in VECTORIZER_FIT_DOC_KEYWORDS),
            None,
        )
        if documents is None or not _is_train_gated(documents, mask_vars):
            reasons.append(
                f"Panggilan {_call_name(call)} pada seluruh df terdeteksi (baris {call.lineno}); "
                "fit hanya pada baris 'split_set' == 'train'."
            )

    if not fit_calls and not _is_train_gated(tree, mask_vars):
        reasons.append(
            "text_vectorization wajib dijalankan setelah split_data: tidak ditemukan "
            "'split_set' maupun data latih ('X_train'/'is_train') pada skrip."
        )

    return reasons
