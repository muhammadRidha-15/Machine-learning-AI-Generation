import ast
import re

FORBIDDEN_IMPORTS = [
    "os", "sys", "subprocess", "shutil", "socket",
    "requests", "urllib", "http", "ftplib", "smtplib",
    "pickle", "marshal", "builtins", "importlib",
]

ALLOWED_IMPORTS = {
    "pandas", "numpy", "sklearn", "matplotlib", "seaborn", "scipy",
    "math", "json", "warnings",
}

DANGEROUS_PATTERNS = [
    r"open\s*\(",
    r"\bexec\s*\(",
    r"\beval\s*\(",
    r"__import__",
    r"globals\s*\(\s*\)",
    r"locals\s*\(\s*\)",
    r"compile\s*\(",
    r"getattr\s*\(",
    r"setattr\s*\(",
    r"delattr\s*\(",
    r"__builtins__",
]


class ValidationResult:
    def __init__(self, is_safe: bool, reason: str = ""):
        self.is_safe = is_safe
        self.reason = reason


def validate_script(script: str) -> ValidationResult:
    # 1. Syntax check via AST parse
    try:
        tree = ast.parse(script)
    except SyntaxError as e:
        return ValidationResult(is_safe=False, reason=f"Syntax error: {e}")

    # 2. Cek import yang digunakan
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                module = alias.name.split(".")[0]
                if module in FORBIDDEN_IMPORTS:
                    return ValidationResult(
                        is_safe=False,
                        reason=f"Forbidden import: {module}"
                    )
                if module not in ALLOWED_IMPORTS:
                    return ValidationResult(
                        is_safe=False,
                        reason=f"Import not allowed: {module}"
                    )
        elif isinstance(node, ast.ImportFrom):
            if node.module:
                module = node.module.split(".")[0]
                if module in FORBIDDEN_IMPORTS:
                    return ValidationResult(
                        is_safe=False,
                        reason=f"Forbidden import: {module}"
                    )
                if module not in ALLOWED_IMPORTS:
                    return ValidationResult(
                        is_safe=False,
                        reason=f"Import not allowed: {module}"
                    )

    # 3. Cek dangerous patterns via regex
    for pattern in DANGEROUS_PATTERNS:
        if re.search(pattern, script):
            return ValidationResult(
                is_safe=False,
                reason=f"Dangerous pattern detected: {pattern}"
            )

    return ValidationResult(is_safe=True)
