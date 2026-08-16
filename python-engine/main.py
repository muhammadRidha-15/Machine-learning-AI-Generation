from fastapi import FastAPI
from routers import profiler, executor, session

app = FastAPI(title="MLFlow Studio Python Engine", version="0.1.0")

app.include_router(profiler.router, prefix="/profile")
app.include_router(executor.router, prefix="/execute")
app.include_router(session.router, prefix="/session")

print('Program Berjalan')
@app.get("/health")
async def health():
    return {"status": "ok", "version": "0.1.0"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=47821, log_level="warning", reload=False, workers=1)

