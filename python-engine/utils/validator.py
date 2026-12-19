import ast

from utils.library_catalog import allowed_import_names

FORBIDDEN_IMPORTS = {
    "os", "sys", "subprocess", "shutil", "socket",
    "requests", "urllib", "http", "ftplib", "smtplib",
    "pickle", "marshal", "builtins", "importlib",
}

ALLOWED_IMPORTS = allowed_import_names()

# Calls that read or execute arbitrary code, plus namespace reflection that
# would hand out `__builtins__` by string key. `getattr`/`setattr` stay
# allowed: scikit-learn code relies on `getattr(model, "feature_importances_", None)`
# and both are harmless while `__builtins__` and `globals()` remain blocked.
FORBIDDEN_CALLS = {"eval", "exec", "compile", "__import__", "open", "globals", "locals"}

# Names used to escape the restricted namespace.
FORBIDDEN_NAMES = {"__builtins__"}
FORBIDDEN_ATTRIBUTES = {"__builtins__", "__globals__", "__subclasses__"}


class ValidationResult:
    def __init__(self, is_safe: bool, reason: str = "", line: int | None = None):
        self.is_safe = is_safe
        self.reason = reason
        self.line = line


def _import_violation(module: str, line: int) -> str | None:
    if module in FORBIDDEN_IMPORTS:
        return f"Impor '{module}' tidak diizinkan (baris {line})."
    if module not in ALLOWED_IMPORTS:
        return f"Impor '{module}' di luar daftar yang diizinkan (baris {line})."
    return None


def _violation(node: ast.AST) -> str | None:
    line = getattr(node, "lineno", 0)
    if isinstance(node, ast.Import):
        for alias in node.names:
            message = _import_violation(alias.name.split(".")[0], line)
            if message:
                return message
    elif isinstance(node, ast.ImportFrom):
        if node.level:
            return f"Impor relatif tidak diizinkan (baris {line})."
        if node.module:
            return _import_violation(node.module.split(".")[0], line)
    elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in FORBIDDEN_CALLS:
        return f"Pemanggilan '{node.func.id}' tidak diizinkan (baris {line})."
    elif isinstance(node, ast.Name) and node.id in FORBIDDEN_NAMES:
        return f"Referensi '{node.id}' tidak diizinkan (baris {line})."
    elif isinstance(node, ast.Attribute) and node.attr in FORBIDDEN_ATTRIBUTES:
        return f"Atribut '{node.attr}' tidak diizinkan (baris {line})."
    return None


def validate_script(script: str) -> ValidationResult:
    try:
        tree = ast.parse(script)
    except SyntaxError as e:
        line = e.lineno
        suffix = f" (baris {line})." if line is not None else ""
        return ValidationResult(is_safe=False, reason=f"Syntax error: {e}{suffix}", line=line)

    nodes = sorted(ast.walk(tree), key=lambda node: (getattr(node, "lineno", 0), getattr(node, "col_offset", 0)))
    for node in nodes:
        message = _violation(node)
        if message:
            return ValidationResult(is_safe=False, reason=message, line=getattr(node, "lineno", None))
    return ValidationResult(is_safe=True)
