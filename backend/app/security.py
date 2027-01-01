import hmac

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Request
from starlette.responses import JSONResponse

from .config import get_settings
from .errors import AppError

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "testserver"}
PUBLIC_PATHS = {"/api/health", "/api/gmail/callback"}


def encrypt(text: str) -> str:
    return _fernet().encrypt(text.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise AppError("The stored Gmail token can't be read with this TOKEN_ENCRYPTION_KEY. Reconnect Gmail.",
                       "TOKEN_UNREADABLE", 409) from exc


def _fernet() -> Fernet:
    key = get_settings().token_encryption_key
    if not key:
        raise AppError("TOKEN_ENCRYPTION_KEY is not set", "NOT_CONFIGURED", 503)
    try:
        return Fernet(key.encode())
    except ValueError as exc:
        raise AppError("TOKEN_ENCRYPTION_KEY is not a valid Fernet key", "NOT_CONFIGURED", 503) from exc


async def guard(request: Request, call_next):
    """Access control for a single-user app.

    With APP_ACCESS_TOKEN set, every call needs it. Without it, only requests addressed to
    this computer are served. Writes always need a custom header, which other websites
    can't send without a CORS preflight that we refuse.
    """
    path = request.url.path
    if request.method == "OPTIONS" or not path.startswith("/api"):
        return await call_next(request)

    def deny(status: int, code: str, message: str):
        return JSONResponse({"code": code, "message": message}, status)

    token = get_settings().app_access_token
    if not token:
        client = request.client.host if request.client else ""
        host = request.url.hostname or ""
        if host not in LOCAL_HOSTS or client not in LOCAL_HOSTS | {"testclient"}:
            return deny(403, "LOCAL_ONLY", "Set APP_ACCESS_TOKEN to use the API from another computer")
    elif path not in PUBLIC_PATHS:
        if not hmac.compare_digest(request.headers.get("x-access-token", "").encode(), token.encode()):
            return deny(401, "ACCESS_TOKEN_REQUIRED", "Access token required")
    if request.method not in ("GET", "HEAD") and request.headers.get("x-jobhunt") != "1":
        return deny(403, "MISSING_HEADER", "X-JobHunt header required")
    return await call_next(request)
