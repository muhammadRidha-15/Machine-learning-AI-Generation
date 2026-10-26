# Jupyter Kernel Runtime — Dependency & Bundling Reference

> **Ticket:** TASK-155
> **Date:** 2026-10-26
> **Scope:** Runtime dependencies, startup detection, sidecar bundling plan

## 1. Runtime Dependencies

Added to `python-engine/requirements.txt`:

| Package | Version | Purpose |
|---------|---------|---------|
| `jupyter_client` | >=8.6,<9 | Manages kernel lifecycle, ZMQ message protocol |
| `ipykernel` | >=6.29,<7 | The kernel subprocess itself (`python -m ipykernel_launcher`) |
| `pyzmq` | >=25.1,<27 | ZMQ transport — required by both client and kernel |

Transitive deps pulled automatically: `traitlets`, `jupyter_core`, `platformdirs`,
`python-dateutil`, `tornado` (used by kernel heartbeat). These are already
satisfied by the ML stack or are pure-Python wheels.

## 2. Startup Detection

`core/jupyter_runtime.py` provides:

- **`check_jupyter_runtime()`** — verifies imports + minimum versions + kernelspec
  discovery. Returns `RuntimeCheckResult` with structured fields:
  - `ready: bool`
  - `missing: list[str]` — packages that failed `import`
  - `incompatible: list[str]` — packages below minimum version
  - `kernel_spec_path: str | None` — path to discovered `python3` kernelspec
  - `python_executable: str | None` — `sys.executable` for kernel subprocess
  - `error: str | None` — catch-all (e.g., kernelspec not found)
  - `user_message: str` — Indonesian, human-readable, suitable for UI toast

- **`get_runtime_env()`** — returns a sanitized `os.environ` copy that blanks
  `JUPYTER_CONFIG_DIR`, `JUPYTER_DATA_DIR`, `JUPYTER_RUNTIME_DIR`, and sets
  `JUPYTER_NO_CONFIG=1`. Pass this to `KernelManager.start_kernel(env=...)`.

### Startup behavior

At sidecar startup (`main.py`), the check runs and logs:
- `[Jupyter] Runtime ready (kernelspec: ...)` on success
- `[Jupyter] WARNING: ...` with actionable install command on failure

The sidecar **starts normally** either way — Jupyter is not required for
existing stateless sandbox execution. The `GET /health/jupyter` endpoint
exposes the check to the Rust client for UI reporting.

## 3. Environment Isolation

Jupyter kernels must NOT depend on:
- Global `~/.jupyter/` config or data directories
- Network access (kernel binds `127.0.0.1` only)
- User-installed kernelspecs outside the sidecar environment

This is enforced by `get_runtime_env()` and will be enforced at
`KernelManager` instantiation in the future `JupyterKernelAdapter`.

## 4. Windows Sidecar Bundling Plan

When PyInstaller bundles the sidecar:

### Required hidden imports
```python
# In PyInstaller .spec or --hidden-import flags:
hiddenimports = [
    "jupyter_client",
    "jupyter_client.provisioning",
    "jupyter_client.provisioning.local_provisioner",
    "ipykernel",
    "ipykernel.kernelspec",
    "ipykernel.ipkernel",
    "zmq",
    "zmq.backend.cython",
    "traitlets",
    "jupyter_core",
    "jupyter_core.paths",
]
```

### Required data files
```python
# ipykernel ships a kernelspec directory that must be bundled:
from PyInstaller.utils.hooks import collect_data_files
datas = collect_data_files("ipykernel", subdir="resources")
```

### Kernel subprocess executable

`ipykernel_launcher` runs as a **separate Python process** — it is NOT
importable by the frozen sidecar. The bundled distribution must include
a Python interpreter (or the same frozen executable in kernel mode).

Options (in preference order):
1. **Embedded Python** — ship `python3.exe` + stdlib in the bundle's
   `_internal/` directory. `KernelManager.kernel_cmd` overridden to
   point at this embedded interpreter.
2. **System Python** — detect system Python at startup, verify it has
   `ipykernel`, use it as kernel process. Fragile but zero-cost.

**Recommendation:** Option 1 for release builds. The Tauri `externalBin`
or `resources` mechanism carries the Python distribution alongside the
Rust binary.

### Connection file security

- Created in `%TEMP%\mlflow-studio-kernels\<session-id>\`
- Permission: current-user-only ACL
- Deleted on `shutdown()` and on sidecar exit (atexit handler)
- Never logged, never returned in HTTP responses, never in `.mlflow`

## 5. Failure Messages

| Scenario | Error code | User message (ID) |
|----------|-----------|-------------------|
| `jupyter_client` missing | `KERNEL_DEPS_MISSING` | Paket `jupyter_client` belum terinstal. Jalankan: `pip install jupyter_client` |
| `ipykernel` missing | `KERNEL_DEPS_MISSING` | Paket `ipykernel` belum terinstal. Jalankan: `pip install ipykernel` |
| `pyzmq` missing | `KERNEL_DEPS_MISSING` | Paket `pyzmq` belum terinstal. Jalankan: `pip install pyzmq` |
| Version too old | `KERNEL_DEPS_INCOMPATIBLE` | Versi paket tidak kompatibel: {detail}. Perbarui dengan: `pip install --upgrade {pkg}` |
| Kernelspec not found | `KERNEL_SPEC_MISSING` | ipykernel kernelspec 'python3' tidak ditemukan. Jalankan: `python -m ipykernel install --user` |
| Kernel won't start | `KERNEL_START_FAILED` | Kernel Jupyter gagal dimulai. Periksa instalasi Python dan ipykernel. |

## 6. Test Coverage

`tests/test_jupyter_runtime.py` covers:
- Structured readiness check (importable, version, kernelspec)
- Real kernel start → handshake → execute → shutdown lifecycle
- Print output capture via IOPub
- Isolated runtime environment construction
- Stateless sandbox still works after Jupyter deps added
