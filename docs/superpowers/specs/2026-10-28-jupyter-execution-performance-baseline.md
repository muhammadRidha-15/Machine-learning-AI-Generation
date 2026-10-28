# Jupyter StepCard Execution Performance Baseline

> **Ticket:** TASK-162  
> **Recorded:** 2026-10-28  
> **Purpose:** Establish a non-gating reference for the stateful Jupyter migration. These values are observational, not timing assertions in CI.

## Method

Run the repeatable harness from the repository root:

```powershell
python python-engine/tests/jupyter_execution_benchmark.py --runs 5
```

Each sample creates a new `SessionManager` in `jupyter` mode, cold-starts one session from a generated CSV with 100 rows and two columns (`feature`, `target`), then runs one representative stateful StepCard:

```python
df['feature_scaled'] = df['feature'] * 2
```

The harness records wall-clock time with `time.perf_counter()`. It shuts down every session before starting the next sample, so startup figures are cold kernel startup measurements. No threshold is asserted because process creation and local antivirus/load can vary materially on desktop Windows.

## Baseline result

Collected on Windows 11 (`10.0.26200`) with Python `3.12.10`, pandas `2.2.3`, ipykernel `6.31.0`, and jupyter_client `8.10.0`:

| Measurement | Samples | Median | Minimum | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Cold session startup | 5 | 1169.91 ms | 1163.90 ms | 1224.75 ms |
| Execute small stateful StepCard | 5 | 67.84 ms | 67.24 ms | 69.67 ms |

Future changes should rerun the same command on a comparable local environment and investigate a sustained, material regression against these medians. The benchmark is deliberately separate from pytest so normal CI is not made timing-flaky.
