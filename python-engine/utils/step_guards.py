"""Step-level guardrails for generated pipeline scripts.

The AST validator in `utils.validator` only enforces sandbox safety. These checks
enforce the text-step contracts that must hold before execution (TICK-948):
`text_vectorization` must run after `split_data`, fit the vectorizer on training
rows only, and keep `max_features` within the hard limit.
"""

import ast
from typing import List, Set

MAX_TEXT_MAX_FEATURES = 5000
MIN_TEXT_MAX_FEATURES = 100
TEXT_VECTORIZERS = {"TfidfVectorizer", "CountVectorizer"}
VECTORIZER_FIT_CALLS = {"fit", "fit_transform"}
VECTORIZER_FIT_DOC_KEYWORDS = {"raw_documents", "X", "documents"}
TRAIN_MASK_STRING = "split_set"


def _call_name(node: ast.Call) -> str | None:
    func = node.func
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return None


def _subtree_mentions_split_set(node: ast.AST) -> bool:
    return any(
        isinstance(sub, ast.Constant) and sub.value == TRAIN_MASK_STRING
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
        if isinstance(sub, ast.Constant) and sub.value == TRAIN_MASK_STRING:
            return True
        if isinstance(sub, ast.Name) and (sub.id in mask_vars or "train" in sub.id.lower()):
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


def guard_reasons(step_type: str | None, code: str) -> List[str]:
    """Return blocking contract violations for a known step type."""
    if (step_type or "").strip().lower() != "text_vectorization":
        return []
    try:
        tree = ast.parse(code)
    except SyntaxError:
        # The AST validator reports syntax errors; nothing to add here.
        return []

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
