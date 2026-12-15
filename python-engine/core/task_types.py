"""Single source of truth for task-type metadata.

Aplikasi hanya mendukung tugas klasifikasi. Menambah jenis tugas baru (regresi,
clustering, time series) berarti menambah satu `TaskType` di sini beserta aset
miliknya (peta model di `algorithm_registry.py`, metrik, plot, guide), lalu
membuka validator di `routers/trainer.py` dan `task_registry.rs`.

Konsumen (algorithm_registry, trainer, trainer_cv) membaca deskriptor, bukan
cabang problem_type.
"""

from dataclasses import dataclass
from typing import Optional, Tuple

from core.algorithm_registry import default_candidate_names


@dataclass(frozen=True)
class TaskType:
    id: str
    names: Tuple[str, ...]
    candidates: Tuple[str, ...]  # default kandidat multi-model
    model_maps: Tuple[str, ...]  # urutan group di algorithm_registry.MODEL_MAPS


TASK_TYPES: Tuple[TaskType, ...] = (
    TaskType(
        id="classification",
        names=("classification", "binary_classification", "multiclass_classification"),
        candidates=tuple(default_candidate_names("classification")),
        model_maps=("classification", "deep_learning"),
    ),
)

_LOOKUP = {name: task for task in TASK_TYPES for name in task.names}


def lookup(problem_type: Optional[str]) -> Optional[TaskType]:
    """Kembalikan deskriptor untuk problem_type; None bila tidak dikenal."""
    return _LOOKUP.get((problem_type or "").strip().lower())


def ensure_classification(problem_type: Optional[str]) -> TaskType:
    """Tolak jenis tugas yang tidak didukung dengan pesan yang bisa ditampilkan."""
    task = lookup(problem_type)
    if task is None:
        raise ValueError(
            f"Hanya tugas klasifikasi yang didukung. Diterima: {problem_type!r}. "
            "Pilih kolom target kategorikal (maksimal 20 nilai unik)."
        )
    return task


def default_candidates(problem_type: Optional[str]) -> list:
    task = lookup(problem_type)
    return list(task.candidates) if task else []


__all__ = [
    "TaskType", "TASK_TYPES", "lookup", "ensure_classification", "default_candidates",
]
