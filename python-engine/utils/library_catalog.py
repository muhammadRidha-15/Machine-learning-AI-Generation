"""Single source of truth for curated Python libraries available to generated scripts.

Tiers:
- ``core``: shipped with the sidecar, always importable.
- ``stdlib``: Python standard-library modules the sandbox allowlists.
- ``default``: installed with the app (``requirements.txt``).
- ``optional``: user-installed through the Library Manager.

``pip_name`` is empty for modules that are not pip packages (stdlib/core built-ins)
so package listings stay accurate.
"""

from dataclasses import dataclass, field


@dataclass(frozen=True)
class LibraryEntry:
    import_name: str
    pip_name: str
    tier: str
    steps: tuple[str, ...] = field(default_factory=tuple)
    offline: bool = True


CATALOG: tuple[LibraryEntry, ...] = (
    # core — always importable
    LibraryEntry("pandas", "pandas", "core"),
    LibraryEntry("numpy", "numpy", "core"),
    LibraryEntry("sklearn", "scikit-learn", "core"),
    LibraryEntry("scipy", "scipy", "core"),
    LibraryEntry("matplotlib", "matplotlib", "core"),
    LibraryEntry("seaborn", "seaborn", "core"),
    LibraryEntry("math", "", "core"),
    LibraryEntry("json", "", "core"),
    LibraryEntry("warnings", "", "core"),
    # stdlib modules allowed inside the sandbox
    LibraryEntry("re", "", "stdlib", steps=("text_cleaning", "text_vectorization", "data_labeling")),
    LibraryEntry("string", "", "stdlib", steps=("text_cleaning",)),
    LibraryEntry("unicodedata", "", "stdlib", steps=("text_cleaning",)),
    LibraryEntry("collections", "", "stdlib"),
    # default — installed with the app
    LibraryEntry("imblearn", "imbalanced-learn", "default", steps=("class_balancing",)),
    LibraryEntry("xgboost", "xgboost", "default", steps=("training", "model_comparison")),
    LibraryEntry("lightgbm", "lightgbm", "default", steps=("training", "model_comparison")),
    LibraryEntry("catboost", "catboost", "default", steps=("training", "model_comparison")),
    LibraryEntry("stopwordsiso", "stopwordsiso", "default", steps=("text_cleaning", "text_vectorization")),
    LibraryEntry("Sastrawi", "PySastrawi", "default", steps=("text_cleaning",)),
    LibraryEntry("vaderSentiment", "vaderSentiment", "default", steps=("data_labeling",)),
    # optional — installed by the user through the Library Manager
    LibraryEntry("emoji", "emoji", "optional", steps=("text_cleaning",)),
    LibraryEntry("shap", "shap", "optional", steps=("evaluation", "feature_selection")),
    LibraryEntry("optuna", "optuna", "optional", steps=("training", "model_comparison")),
)


def allowed_import_names() -> set[str]:
    """Top-level import names accepted by the AST validator (every tier)."""
    return {entry.import_name for entry in CATALOG}


def required_entries() -> tuple[LibraryEntry, ...]:
    """Pip-installable entries shipped with the app (``core`` + ``default``)."""
    return tuple(
        entry for entry in CATALOG if entry.tier in ("core", "default") and entry.pip_name
    )


def optional_entries() -> tuple[LibraryEntry, ...]:
    """Pip-installable entries the user installs on demand."""
    return tuple(entry for entry in CATALOG if entry.tier == "optional" and entry.pip_name)


def find_entry(import_name: str) -> LibraryEntry | None:
    for entry in CATALOG:
        if entry.import_name == import_name:
            return entry
    return None
