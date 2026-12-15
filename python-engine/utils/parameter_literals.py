"""Conservative source proof for step parameter review; never executes code."""

import ast
import math
from collections import Counter


# Only known owners. Unsupported techniques intentionally produce no candidates.
OWNERS = {
    "training": {
        "sklearn.ensemble.RandomForestClassifier": {"max_depth", "n_estimators", "max_features"},
        "sklearn.linear_model.LogisticRegression": {"C", "max_iter"},
        "sklearn.svm.SVC": {"C", "kernel"},
        "sklearn.neural_network.MLPClassifier": {"hidden_layer_sizes", "max_iter"},
        "xgboost.XGBClassifier": {"n_estimators", "max_depth", "learning_rate"},
    },
    "split_data": {"sklearn.model_selection.train_test_split": {"test_size"}},
    "missing_values": {"sklearn.impute.SimpleImputer": {"strategy"}},
    "scaling": {"sklearn.preprocessing.MinMaxScaler": {"feature_range"}},
    "encoding": {
        "sklearn.preprocessing.OneHotEncoder": {"handle_unknown"},
        "sklearn.preprocessing.OrdinalEncoder": {"handle_unknown"},
    },
    "feature_selection": {
        "sklearn.feature_selection.SelectKBest": {"k"},
        "sklearn.feature_selection.VarianceThreshold": {"threshold"},
    },
    "feature_engineering": {
        "sklearn.feature_extraction.text.TfidfVectorizer": {"max_features"},
        "sklearn.feature_extraction.text.CountVectorizer": {"max_features"},
    },
    "text_vectorization": {
        "sklearn.feature_extraction.text.TfidfVectorizer": {
            "max_features", "min_df", "lowercase", "stop_words",
        },
        "sklearn.feature_extraction.text.CountVectorizer": {
            "max_features", "min_df", "lowercase", "stop_words",
        },
    },
    # Arbitrary regex/string cleaning steps have no single sklearn constructor owner.
    "text_cleaning": {},
    "dimensionality_reduction": {"sklearn.decomposition.PCA": {"n_components"}},
    "class_balancing": {"sklearn.utils.resample": {"replace", "n_samples"}},
    # Arbitrary outlier comparisons are not proof.
    "outlier_removal": {},
    "drop_irrelevant": {"pandas.DataFrame.drop": {"columns"}},
}


def extract_parameter_literals(code: str, step_type: str, names: list[str]) -> dict:
    owners = OWNERS.get(step_type, {})
    if not owners:
        return {}
    tree = ast.parse(code)
    bindings = Counter()
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
            bindings[node.id] += 1
        elif isinstance(node, ast.arg):
            bindings[node.arg] += 1
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.MatchAs, ast.MatchStar, ast.ExceptHandler)):
            bindings[node.name] += 1
        elif isinstance(node, ast.MatchMapping):
            bindings[node.rest] += 1
        elif isinstance(node, ast.alias):
            if node.name == "*":
                return {}
            bindings[node.asname or node.name.split(".")[0]] += 1
        elif isinstance(node, ast.Attribute) and isinstance(node.ctx, (ast.Store, ast.Del)):
            return {}

    imports = {}
    direct_calls = set()
    for statement in tree.body:
        if isinstance(statement, (ast.Import, ast.ImportFrom)):
            for item in statement.names:
                local = item.asname or item.name.split(".")[0]
                if bindings[local] != 1:
                    continue
                if isinstance(statement, ast.Import):
                    imports[local] = (item.name if item.asname else local, statement.lineno)
                elif statement.level == 0 and statement.module:
                    imports[local] = (f"{statement.module}.{item.name}", statement.lineno)
        elif isinstance(statement, (ast.Assign, ast.AnnAssign, ast.Expr)) and isinstance(statement.value, ast.Call):
            direct_calls.add(statement.value)

    def owner(node):
        root = node
        parts = []
        while isinstance(root, ast.Attribute):
            parts.append(root.attr)
            root = root.value
        if isinstance(root, ast.Name) and root.id in imports:
            path, line = imports[root.id]
            if line < node.lineno:
                return ".".join([path, *reversed(parts)])
        return None

    # Non-direct calls and indirect references prevent claiming unique ownership.
    sites = {}
    requested = set(names)
    call_targets = {node.func for node in ast.walk(tree) if isinstance(node, ast.Call)}
    for node in ast.walk(tree):
        if isinstance(node, (ast.Name, ast.Attribute)) and node not in call_targets and owner(node) in owners:
            return {}
        if isinstance(node, ast.Call):
            for name in owners.get(owner(node.func), set()) & requested:
                sites.setdefault(name, []).append(node)
    values = {}
    for name, calls in sites.items():
        if len(calls) != 1 or calls[0] not in direct_calls:
            continue
        call = calls[0]
        if any(keyword.arg is None for keyword in call.keywords) or any(isinstance(arg, ast.Starred) for arg in call.args):
            continue
        # Most constructors require keyword-only proof; these functions take data positionally.
        target = owner(call.func)
        if target not in {"sklearn.model_selection.train_test_split", "sklearn.utils.resample"}:
            limit = {"pandas.merge": 2, "pandas.DataFrame.drop": 1, "sklearn.feature_selection.SelectKBest": 1}.get(target, 0)
            if len(call.args) > limit:
                continue
        matches = [keyword.value for keyword in call.keywords if keyword.arg == name]
        if len(matches) == 1 and (value := _plain_literal(matches[0])) is not None:
            values[name] = value
    return values


def _plain_literal(node):
    if isinstance(node, ast.Constant):
        value = node.value
        if type(value) is int and -(2**63) <= value < 2**63:
            return value
        if type(value) in (str, bool) or (type(value) is float and math.isfinite(value)):
            return value
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        if isinstance(node.operand, ast.Constant):
            value = _plain_literal(node.operand)
            if type(value) in (int, float):
                return -value if isinstance(node.op, ast.USub) else value
    if isinstance(node, (ast.List, ast.Tuple)) and all(isinstance(item, (ast.Constant, ast.UnaryOp)) for item in node.elts):
        values = [_plain_literal(item) for item in node.elts]
        if all(value is not None for value in values):
            return values
    return None
