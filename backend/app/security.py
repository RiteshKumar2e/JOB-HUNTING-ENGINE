import hmac

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Request
from starlette.responses import JSONResponse, RedirectResponse, Response

from .config import get_settings
from .errors import AppError
from .services import phone as phones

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

    Without APP_ACCESS_TOKEN only requests addressed to this computer are served. With it,
    every call but PUBLIC_PATHS needs it. Either way, a paired phone may use its own code. Writes always need a custom header, which other
    websites can't send without a CORS preflight that we refuse.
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

    if get_settings().multi_user:
        return await _check_account(request, call_next, deny)
    local = (request.url.hostname or "") in LOCAL_HOSTS and (request.client.host if request.client else "") in LOCAL_HOSTS | {"testclient"}
    owner, sent = get_settings().app_access_token, request.headers.get("x-access-token", "")
    allowed = hmac.compare_digest(sent.encode(), owner.encode()) if owner else local
    if not allowed and not (owner and path in PUBLIC_PATHS):
        # The paired phone. It can't make or remove pairings.
        try:
            phone = not path.startswith("/api/phone") and await phones.allows(sent)
            if not phone and not owner and not await phones.paired():
                return deny(403, "LOCAL_ONLY", "No phone is connected. Connect one in Settings on the computer.")
        except AppError as exc:
            return deny(exc.status, exc.code, exc.message)
        if not phone:
            return deny(401, "ACCESS_TOKEN_REQUIRED", "Access token required" if owner else "This phone isn't connected any more. Connect it again from Settings on the computer.")
    if request.method not in ("GET", "HEAD") and request.headers.get("x-jobhunt") != "1":
        return deny(403, "MISSING_HEADER", "X-JobHunt header required")
    return await call_next(request)


COOKIE = "jobhunt_session"
OPEN = {"/api/health", "/api/auth/register", "/api/auth/login", "/api/auth/verify", "/api/auth/forgot", "/api/auth/reset"}
NOT_FROM_PHONE = ("/api/phone", "/api/auth", "/api/account", "/api/admin")


async def _check_account(request: Request, call_next, deny) -> Response:
    """With accounts, every call belongs to somebody, and runs with only that person's database in reach."""
    from . import tenant
    from .services import accounts
    path = request.url.path
    if request.method not in ("GET", "HEAD") and request.headers.get("x-jobhunt") != "1":
        return deny(403, "MISSING_HEADER", "X-JobHunt header required")
    if path in OPEN:
        return await call_next(request)
    try:
        code = request.headers.get("x-access-token", "")
        if code and path.startswith(NOT_FROM_PHONE):
            return deny(403, "NOT_FROM_PHONE", "Do this on the website")
        row = await accounts.from_phone(code) if code else await accounts.from_session(request.cookies.get(COOKIE, ""))
        if path.startswith("/api/admin") and not accounts.is_admin(row["email"]):
            return deny(404, "NOT_FOUND", "Not found")
        mine = await accounts.open_tenant(row)
    except AppError as exc:
        return deny(exc.status, exc.code, exc.message)
    with tenant.acting_as(mine):
        return await call_next(request)
