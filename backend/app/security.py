import hmac

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Request
from starlette.responses import JSONResponse, RedirectResponse, Response

from .config import get_settings
from .errors import AppError
from .services import auth

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "testserver"}
PUBLIC_PATHS = {"/api/health", "/api/gmail/callback", "/api/auth/state", "/api/auth/register", "/api/auth/login", "/api/auth/logout"}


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
    """Access control for a single-owner app.

    Everything but PUBLIC_PATHS needs the owner's session cookie, or APP_ACCESS_TOKEN in a
    header for scripts. Without APP_ACCESS_TOKEN only requests addressed to this computer are
    served, so a stranger can't register first. Writes always need a custom header, which
    other websites can't send without a CORS preflight that we refuse.
    """
    https = get_settings().enforce_https
    if https and request.headers.get("x-forwarded-proto", request.url.scheme) != "https":
        return RedirectResponse(request.url.replace(scheme="https"), 308)
    response = await _check(request, call_next)
    if https:
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


async def _check(request: Request, call_next) -> Response:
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
    if request.method not in ("GET", "HEAD") and request.headers.get("x-jobhunt") != "1":
        return deny(403, "MISSING_HEADER", "X-JobHunt header required")
    if path not in PUBLIC_PATHS:
        by_header = bool(token) and hmac.compare_digest(request.headers.get("x-access-token", "").encode(), token.encode())
        try:
            if not by_header and not await auth.signed_in(request.cookies.get(auth.COOKIE)):
                return deny(401, "SIGN_IN", "Sign in to continue")
        except AppError as exc:
            return deny(exc.status, exc.code, exc.message)
    return await call_next(request)
