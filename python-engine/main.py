import os
import signal
import subprocess
import sys
import urllib.request
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI
from routers import executor, packages, profiler, session, trainer, validate, visualizer
from core.session_manager import session_manager
from core.diagnostics_context import DiagnosticsMiddleware, emit, writer


@asynccontextmanager
async def lifespan(_app: FastAPI):
    emit("startup", "start")
    try:
        yield
    finally:
        session_manager.shutdown()
        emit("shutdown", "shutdown")
        writer.close()


app = FastAPI(title="MLFlow Studio Python Engine", version="0.1.0", lifespan=lifespan)
app.add_middleware(DiagnosticsMiddleware)

app.include_router(profiler.router, prefix="/profile")
app.include_router(executor.router, prefix="/execute")
app.include_router(validate.router, prefix="/validate")
app.include_router(session.router, prefix="/session")
app.include_router(trainer.router, prefix="/trainer")
app.include_router(visualizer.router, prefix="/plots")
app.include_router(packages.router, prefix="/packages")


# Backward-compatibility aliases
@app.post("/train", include_in_schema=False)
async def train_alias(request: trainer.TrainRequest):
    return await trainer.train_endpoint(request)


@app.post("/profiler/preview", include_in_schema=False)
async def profiler_preview_alias(request: profiler.FilePreviewRequest):
    return await profiler.preview_file(request)


@app.get("/health")
async def health():
    return {"status": "ok", "version": "0.1.0"}


@app.get("/health/jupyter")
async def health_jupyter():
    """Structured readiness check for Jupyter kernel runtime."""
    from core.jupyter_runtime import check_jupyter_runtime

    result = check_jupyter_runtime()
    return result.to_dict()


def free_port_if_occupied(port: int = 47821):
    """Bebaskan port 47821 jika ditempati zombie process yang tidak merespon /health."""
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/health")
        with urllib.request.urlopen(req, timeout=0.5) as resp:
            if resp.status == 200:
                return  # Port aktif dan sehat
    except Exception:
        pass  # Port tidak merespon health check

    if sys.platform == "win32":
        try:
            cmd = f'netstat -ano | findstr :{port}'
            output = subprocess.check_output(cmd, shell=True, text=True)
            for line in output.strip().splitlines():
                parts = line.split()
                if len(parts) >= 5 and "LISTENING" in line:
                    pid = parts[-1]
                    if pid and pid != str(os.getpid()):
                        subprocess.call(
                            f"taskkill /F /PID {pid}",
                            shell=True,
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,
                        )
        except Exception:
            pass


if __name__ == "__main__":
    free_port_if_occupied(47821)

    # Structured Jupyter runtime check at startup
    from core.jupyter_runtime import check_jupyter_runtime

    jupyter_check = check_jupyter_runtime()
    if jupyter_check.ready:
        print(f"[Jupyter] Runtime ready (kernelspec: {jupyter_check.kernel_spec_path})")
    else:
        print(f"[Jupyter] WARNING: {jupyter_check.user_message}")

    print('MLFlow Studio Python Engine Berjalan (Port 47821)...')

    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=47821,
        log_level="warning",
        reload=False,
    )
    server = uvicorn.Server(config)

    def signal_handler(_sig, _frame):
        server.should_exit = True

    signal.signal(signal.SIGINT, signal_handler)
    signal.signal(signal.SIGTERM, signal_handler)

    try:
        server.run()
    except KeyboardInterrupt:
        pass


