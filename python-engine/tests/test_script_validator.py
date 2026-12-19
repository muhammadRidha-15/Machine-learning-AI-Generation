from utils.validator import validate_script


def test_allows_common_feature_importance_and_plot_patterns():
    code = (
        "import matplotlib\n"
        "matplotlib.use('Agg')\n"
        "import matplotlib.pyplot as plt\n"
        "from sklearn.inspection import permutation_importance\n"
        "values = getattr(model, 'feature_importances_', None)\n"
        "if values is None:\n"
        "    values = permutation_importance(model, X, y).importances_\n"
        "fig.savefig('feature_importance.png', dpi=150)\n"
    )
    result = validate_script(code)
    assert result.is_safe, result.reason


def test_ignores_forbidden_words_inside_strings_and_comments():
    code = "label = 'open( file )'\n# open( and eval( are just words here\nprint('eval(')\n"
    assert validate_script(code).is_safe


def test_rejects_forbidden_imports_with_line_number():
    result = validate_script("import numpy as np\nimport os\n")
    assert not result.is_safe
    assert "os" in result.reason
    assert "baris 2" in result.reason
    assert result.line == 2

    assert not validate_script("from urllib.parse import urlparse").is_safe
    assert not validate_script("import pickle").is_safe


def test_rejects_imports_outside_allowlist():
    result = validate_script("import torch\n")
    assert not result.is_safe
    assert "torch" in result.reason


def test_rejects_relative_import():
    assert not validate_script("from .helpers import thing").is_safe


def test_rejects_unsafe_calls():
    for code in ["eval('1')", "exec('x = 1')", "compile('1', 'f', 'eval')",
                 "__import__('os')", "open('out.csv', 'w')",
                 "df = globals()['df']", "x = locals()"]:
        result = validate_script(code)
        assert not result.is_safe, code
        assert "baris 1" in result.reason


def test_rejects_builtins_escape():
    assert not validate_script("x = __builtins__").is_safe
    assert not validate_script("x = ().__class__.__subclasses__()").is_safe


def test_reports_syntax_error():
    result = validate_script("def broken(:\n")
    assert not result.is_safe
    assert "Syntax" in result.reason
    assert "baris 1" in result.reason
    assert result.line == 1

    dotted = validate_script("x = 1\ny = 2\nz = (\n")
    assert not dotted.is_safe
    assert dotted.line is not None
    assert f"baris {dotted.line}" in dotted.reason
