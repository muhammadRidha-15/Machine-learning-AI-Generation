"""Deterministic, serializable history for Jupyter StepCard replay."""

from __future__ import annotations

from dataclasses import dataclass, field
from hashlib import sha256
from pathlib import Path
from typing import Any, Iterable
from uuid import uuid4

from utils.validator import validate_script


EXECUTION_MANIFEST_VERSION = 1


def _file_sha256(path: str) -> str:
    digest = sha256()
    with Path(path).open("rb") as dataset:
        for chunk in iter(lambda: dataset.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _script_sha256(code: str) -> str:
    return sha256(code.encode("utf-8")).hexdigest()


@dataclass
class ExecutionManifest:
    """Successful, replayable stateful steps for one dataset session."""

    csv_path: str
    target_column: str | None = None
    dataset_sha256: str = field(init=False)
    steps: list[dict[str, Any]] = field(default_factory=list)
    artifacts: list[dict[str, Any]] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.dataset_sha256 = _file_sha256(self.csv_path)

    def record_success(
        self,
        code: str,
        execution_time_ms: int,
        artifacts: Iterable[dict[str, Any]],
    ) -> dict[str, Any]:
        step = {
            "step_id": str(uuid4()),
            "position": len(self.steps) + 1,
            "status": "success",
            "validated": True,
            "replayable": True,
            "code": code,
            "code_sha256": _script_sha256(code),
            "result_summary": {"execution_time_ms": execution_time_ms},
        }
        self.steps.append(step)
        self.artifacts = list(artifacts)
        return step

    def as_dict(self) -> dict[str, Any]:
        return {
            "execution_manifest_version": EXECUTION_MANIFEST_VERSION,
            "dataset": {
                "source_path_hint": self.csv_path.replace("\\", "/"),
                "sha256": self.dataset_sha256,
            },
            "objective": {"target_column": self.target_column},
            "steps": [dict(step) for step in self.steps],
            "artifacts": [dict(artifact) for artifact in self.artifacts],
        }


def replayable_steps(manifest: dict[str, Any], csv_path: str) -> list[dict[str, Any]]:
    """Validate persisted replay input and return its ordered successful steps.

    Failed, skipped, and pending records are deliberately ignored. A malformed
    successful entry is unsafe to skip because doing so changes later state, so
    it fails the entire replay before dispatching that entry.
    """
    if manifest.get("execution_manifest_version") != EXECUTION_MANIFEST_VERSION:
        raise RuntimeError("REPLAY_FAILED: Unsupported execution manifest version")
    dataset = manifest.get("dataset") or {}
    if dataset.get("sha256") != _file_sha256(csv_path):
        raise RuntimeError("REPLAY_FAILED: Dataset identity does not match the manifest")

    successful = [step for step in manifest.get("steps", []) if step.get("status") == "success"]
    ordered = sorted(successful, key=lambda step: step.get("position", 0))
    expected_position = 1
    for step in ordered:
        if step.get("position") != expected_position:
            raise RuntimeError("REPLAY_FAILED: Successful steps are not in deterministic order")
        expected_position += 1
        if not step.get("validated") or not step.get("replayable"):
            raise RuntimeError("REPLAY_FAILED: A successful step is not replayable")
        code = step.get("code")
        if not isinstance(code, str) or step.get("code_sha256") != _script_sha256(code):
            raise RuntimeError("REPLAY_FAILED: A replay script failed integrity verification")
        validation = validate_script(code)
        if not validation.is_safe:
            raise RuntimeError("REPLAY_FAILED: A replay script no longer passes validation")
    return ordered
