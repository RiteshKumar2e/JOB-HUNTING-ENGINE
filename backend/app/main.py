import asyncio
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
from .routers.accounts import router as accounts_router
from .routers.api import router
from .security import guard
from .services import accounts, daily, phone
from .services.profile import seed
from .services.automation import worker
from .services.tasks import tasks

log = logging.getLogger("jobhunt")


async def prepare_database() -> None:
    if get_settings().multi_user:
        await accounts.setup()
        return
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
    daily.cut_short = ""
    clock = asyncio.create_task(daily.loop())
    hello = asyncio.create_task(phone.announce())
    yield
    daily.cut_short = "The backend was closed"
    clock.cancel()
    hello.cancel()
    for _, task in list(tasks.running.values()):
        task.cancel()
    await worker.shutdown()
    if tasks.running:
        await asyncio.wait([t for _, t in tasks.running.values()], timeout=10)
    if get_settings().multi_user:
        await accounts.close()
    else:
        await get_db().close()
        set_db(None)


app = FastAPI(title="JobHunt Engine", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(BaseHTTPMiddleware, dispatch=guard)
app.add_middleware(CORSMiddleware, allow_origins=[get_settings().frontend_origin], allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Content-Type", "X-JobHunt", "X-Access-Token"], expose_headers=["Content-Disposition"])
app.include_router(router)
app.include_router(accounts_router)


@app.exception_handler(AppError)
async def app_error(_: Request, exc: AppError):
    return JSONResponse({"code": exc.code, "message": exc.message, **exc.extra}, exc.status)


@app.exception_handler(RequestValidationError)
async def invalid(_: Request, exc: RequestValidationError):
    problems = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse({"code": "INVALID_INPUT", "message": "; ".join(f"{p['field']}: {p['message']}" for p in problems[:4]), "problems": problems}, 422)
