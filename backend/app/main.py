import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from .config import get_settings
from .db import get_db, set_db
from .errors import AppError
from .routers.api import router
from .routers.auth import router as auth_router
from .security import guard
from .services.profile import seed
from .services.tasks import tasks

log = logging.getLogger("jobhunt")


async def prepare_database() -> None:
    applied = await get_db().migrate()
    if applied:
        log.info("applied migrations: %s", ", ".join(applied))
    await seed()
    await tasks.recover()


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        await prepare_database()
    except AppError as exc:
        # Start anyway, so the web app can explain what to configure. Every data call returns the same error.
        log.error("Database not ready: %s", exc.message)
    yield
    await tasks.stop_all()
    await get_db().close()
    set_db(None)


app = FastAPI(title="JobHunt Engine", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(BaseHTTPMiddleware, dispatch=guard)
app.add_middleware(CORSMiddleware, allow_origins=[get_settings().frontend_origin], allow_credentials=True, allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Content-Type", "X-JobHunt", "X-Access-Token"], expose_headers=["Content-Disposition"])
app.include_router(auth_router)
app.include_router(router)


@app.exception_handler(AppError)
async def app_error(_: Request, exc: AppError):
    return JSONResponse({"code": exc.code, "message": exc.message, **exc.extra}, exc.status)


@app.exception_handler(RequestValidationError)
async def invalid(_: Request, exc: RequestValidationError):
    problems = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse({"code": "INVALID_INPUT", "message": "; ".join(f"{p['field']}: {p['message']}" for p in problems[:4]), "problems": problems}, 422)
