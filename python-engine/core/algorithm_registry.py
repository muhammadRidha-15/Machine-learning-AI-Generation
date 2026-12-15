"""Registry algoritma yang dibaca dari `ai-reference/algorithms/catalog.json`.

`catalog.json` adalah single source of truth untuk daftar model, alias, kelas
Python, status scaling, dan kandidat default. Modul ini hanya mengimpor kelas
model dari path yang tertulis di katalog tepercaya tersebut.
"""

import importlib
import json
import sys
from pathlib import Path
from typing import Dict, Any, List, Optional, Tuple, Type
import inspect


def normalize_name(name: str) -> str:
    return (
        name.lower()
        .replace(" ", "")
        .replace("-", "")
        .replace("_", "")
        .replace("/", "")
        .replace("(", "")
        .replace(")", "")
    )


def _catalog_search_paths() -> List[Path]:
    paths: List[Path] = []
    here = Path(__file__).resolve()
    if len(here.parents) >= 3:
        paths.append(here.parents[2] / "ai-reference" / "algorithms" / "catalog.json")
    bundle_dir = getattr(sys, "_MEIPASS", None)
    if bundle_dir:
        bundle = Path(bundle_dir)
        paths.extend([
            bundle / "ai-reference" / "algorithms" / "catalog.json",
            bundle / "algorithms" / "catalog.json",
            bundle / "catalog.json",
        ])
    paths.append(Path.cwd() / "ai-reference" / "algorithms" / "catalog.json")
    return paths


def load_catalog(path: Optional[Path] = None) -> List[Dict[str, Any]]:
    """Baca katalog algoritma dari path tertentu atau lokasi repo/bundle."""
    if path is None:
        for candidate in _catalog_search_paths():
            if candidate.is_file():
                path = candidate
                break
        else:
            raise FileNotFoundError("ai-reference/algorithms/catalog.json tidak ditemukan")
    with open(path, "r", encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, list):
        raise ValueError("catalog.json harus berupa array algoritma.")
    return data


_CATALOG_ENTRIES: List[Dict[str, Any]] = load_catalog()


def _import_model_class(entry: Dict[str, Any]) -> Optional[Type]:
    module_name = entry.get("python_module")
    class_name = entry.get("python_class")
    if not isinstance(module_name, str) or not isinstance(class_name, str):
        return None
    try:
        module = importlib.import_module(module_name)
        return getattr(module, class_name)
    except (ImportError, AttributeError):
        return None


def _entry_lookup_keys(entry: Dict[str, Any]) -> List[str]:
    raw_values: List[Any] = [entry.get("id"), entry.get("name")]
    aliases = entry.get("aliases")
    if isinstance(aliases, list):
        raw_values.extend(aliases)
    keys: List[str] = []
    for raw in raw_values:
        if not isinstance(raw, str):
            continue
        key = normalize_name(raw)
        if key and key not in keys:
            keys.append(key)
    return keys


def build_model_registry(
    entries: List[Dict[str, Any]],
) -> Tuple[Dict[str, Dict[str, Optional[Type]]], Dict[str, str]]:
    """Bangun peta lookup dan peta paket wajib dari daftar entri katalog."""
    model_maps: Dict[str, Dict[str, Optional[Type]]] = {}
    required_packages: Dict[str, str] = {}

    for entry in entries:
        model_cls = _import_model_class(entry)
        keys = _entry_lookup_keys(entry)
        category = str(entry.get("category") or "classification")
        guide_file = str(entry.get("guide_file") or "")
        guide_group = (
            guide_file.split("/", 1)[0].replace("-", "_")
            if "/" in guide_file
            else category
        )
        group_names = [category]
        if guide_group and guide_group not in group_names:
            group_names.append(guide_group)

        for group_name in group_names:
            model_map = model_maps.setdefault(group_name, {})
            for key in keys:
                model_map[key] = model_cls

        package = entry.get("required_package")
        if model_cls is None and isinstance(package, str) and package:
            for key in keys:
                required_packages[key] = package

    return model_maps, required_packages


MODEL_MAPS: Dict[str, Dict[str, Optional[Type]]]
_REQUIRED_PACKAGES: Dict[str, str]
MODEL_MAPS, _REQUIRED_PACKAGES = build_model_registry(_CATALOG_ENTRIES)


def default_candidate_names(
    problem_type: Optional[str] = "classification",
    entries: Optional[List[Dict[str, Any]]] = None,
) -> List[str]:
    catalog = _CATALOG_ENTRIES if entries is None else entries
    category = (problem_type or "classification").strip().lower()
    return [
        str(entry.get("name"))
        for entry in catalog
        if entry.get("default_candidate") is True
        and str(entry.get("category") or "classification").strip().lower() == category
    ]


def get_scale_sensitive_models(
    entries: Optional[List[Dict[str, Any]]] = None,
) -> Tuple[Type, ...]:
    catalog = _CATALOG_ENTRIES if entries is None else entries
    models: List[Type] = []
    for entry in catalog:
        if entry.get("requires_scaling") is not True:
            continue
        model_cls = _import_model_class(entry)
        if model_cls is not None and model_cls not in models:
            models.append(model_cls)
    return tuple(models)


def is_scale_sensitive_algorithm(
    algorithm: str,
    entries: Optional[List[Dict[str, Any]]] = None,
) -> bool:
    catalog = _CATALOG_ENTRIES if entries is None else entries
    key = normalize_name(algorithm or "")
    if not key:
        return False
    for entry in catalog:
        if key in _entry_lookup_keys(entry):
            return entry.get("requires_scaling") is True
    return False


def get_model_class(problem_type: str, algorithm: str) -> Type:
    from core.task_types import lookup as lookup_task

    norm_alg = normalize_name(algorithm)
    task = lookup_task(problem_type)

    # Jenis tugas tak dikenal tidak jatuh ke katalog klasifikasi.
    for map_name in (task.model_maps if task else ()):
        model_map = MODEL_MAPS.get(map_name, {})
        if norm_alg in model_map:
            model_cls = model_map[norm_alg]
            if model_cls is None:
                package = _REQUIRED_PACKAGES.get(norm_alg, "yang dibutuhkan")
                raise ValueError(
                    f"Paket '{package}' belum terpasang. Instal paket {package} untuk menggunakan algoritma '{algorithm}'."
                )
            return model_cls

    raise ValueError(f"Unsupported algorithm '{algorithm}' for problem type '{problem_type}'.")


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

    if model_cls.__name__ == "LogisticRegression" and "max_iter" not in params:
        params["max_iter"] = 1000
    if model_cls.__name__ == "SVC" and "probability" not in params:
        params["probability"] = True

    try:
        return model_cls(**params)
    except TypeError:
        params.pop("random_state", None)
    return model_cls(**params)
