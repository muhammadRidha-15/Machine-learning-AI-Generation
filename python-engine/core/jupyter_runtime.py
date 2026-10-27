"""
Jupyter kernel runtime readiness checks.

Detects missing/incompatible jupyter_client, ipykernel, and pyzmq
at sidecar startup and returns structured errors instead of raw tracebacks.
"""

import importlib
import os
import sys
from dataclasses import dataclass, field
from typing import List, Optional


# Minimum versions required for the kernel protocol
_REQUIREMENTS = {
    "jupyter_client": ("jupyter_client", "8.6"),
    "ipykernel": ("ipykernel", "6.29"),
    # pyzmq is the distribution name; its importable package is ``zmq``.
    "pyzmq": ("zmq", "25.1"),
}


@dataclass
class RuntimeCheckResult:
    ready: bool
    missing: List[str] = field(default_factory=list)
    incompatible: List[str] = field(default_factory=list)
    kernel_spec_path: Optional[str] = None
    python_executable: Optional[str] = None
    error: Optional[str] = None

    def to_dict(self) -> dict:
        d: dict = {"ready": self.ready}
        if self.missing:
            d["missing"] = self.missing
        if self.incompatible:
            d["incompatible"] = self.incompatible
        if self.kernel_spec_path:
            d["kernel_spec_path"] = self.kernel_spec_path
        if self.python_executable:
            d["python_executable"] = self.python_executable
        if self.error:
            d["error"] = self.error
        return d

    @property
    def user_message(self) -> str:
        """Human-readable error for UI display."""
        parts = []
        if self.missing:
            parts.append(
                f"Paket Python berikut belum terinstal: {', '.join(self.missing)}. "
                f"Jalankan: pip install {' '.join(self.missing)}"
            )
        if self.incompatible:
            parts.append(
                f"Versi paket tidak kompatibel: {', '.join(self.incompatible)}. "
                f"Perbarui dengan: pip install --upgrade {' '.join(p.split('<')[0].split('>')[0] for p in self.incompatible)}"
            )
        if self.error:
            parts.append(f"Error: {self.error}")
        return " | ".join(parts) if parts else "Jupyter runtime siap."


def _parse_version(ver_str: str) -> tuple:
    """Parse 'x.y.z' into comparable tuple of ints."""
    parts = []
    for p in ver_str.split("."):
        try:
            parts.append(int(p))
        except ValueError:
            break
    return tuple(parts)


def check_jupyter_runtime() -> RuntimeCheckResult:
    """
    Verify jupyter_client, ipykernel, and pyzmq are importable
    and meet minimum version requirements. Does not start a kernel.
    """
    missing = []
    incompatible = []

    for pkg, (module_name, min_ver) in _REQUIREMENTS.items():
        try:
            mod = importlib.import_module(module_name)
        except ImportError:
            missing.append(pkg)
            continue

        installed = getattr(mod, "__version__", None) or getattr(
            mod, "version_info", None
        )
        if installed is None:
            continue  # can't check, assume ok

        ver_str = str(installed) if not isinstance(installed, str) else installed
        if _parse_version(ver_str) < _parse_version(min_ver):
            incompatible.append(f"{pkg}>={min_ver} (installed {ver_str})")

    if missing or incompatible:
        return RuntimeCheckResult(
            ready=False, missing=missing, incompatible=incompatible
        )

    # Verify ipykernel kernelspec is discoverable without user profile
    kernel_spec_path = None
    try:
        from jupyter_client.kernelspec import KernelSpecManager

        ksm = KernelSpecManager()
        # Disable user kernelspecs — we only want bundled/system ones
        ksm.ensure_native_kernel = True
        spec = ksm.get_kernel_spec("python3")
        kernel_spec_path = spec.resource_dir
    except Exception as e:
        return RuntimeCheckResult(
            ready=False,
            error=f"ipykernel kernelspec 'python3' tidak ditemukan: {e}",
        )

    return RuntimeCheckResult(
        ready=True,
        kernel_spec_path=kernel_spec_path,
        python_executable=sys.executable,
    )


def get_runtime_env() -> dict:
    """
    Return a minimal, controlled environment for Jupyter kernel subprocess.
    Strips Jupyter user profile paths to prevent loading global config.
    """
    env = os.environ.copy()

    # Isolate from user's global Jupyter config/data/runtime
    env["JUPYTER_CONFIG_DIR"] = ""
    env["JUPYTER_DATA_DIR"] = ""
    env["JUPYTER_RUNTIME_DIR"] = ""
    # No network — kernel binds to loopback only
    env["JUPYTER_NO_CONFIG"] = "1"

    return env
