"""The owner's account: one per installation, a scrypt password hash, and sessions kept in Turso."""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import secrets
import time
from datetime import datetime, timedelta, timezone

from ..config import get_settings
from ..db import get_db, now_iso
from ..errors import AppError

COOKIE = "jobhunt_session"
DAYS = 30
N, R, P = 2**15, 8, 1
FREE_TRIES, WAIT = 5, 60  # wrong passwords before a pause, and its length in seconds
CACHE = 60

_known: dict[str, float] = {}  # token hash -> trusted until (monotonic); saves a Turso round trip on every call
_failures: list[float] = []


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=N, r=R, p=P, maxmem=64 * 1024 * 1024, dklen=32)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}${_scrypt(password, salt).hex()}"


def check_password(password: str, stored: str) -> bool:
    salt, digest = stored.split("$")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)).hex(), digest)


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def forget_cache() -> None:
    _known.clear()
    _failures.clear()


async def account() -> dict | None:
    return await get_db().one("SELECT * FROM account WHERE id=1")


async def open_session() -> str:
    token = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(days=DAYS)).isoformat(timespec="seconds")
    await get_db().transaction([("DELETE FROM sessions WHERE expires_at < ?", (now_iso(),)),
                          ("INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?,1,?,?)", (_digest(token), now_iso(), expires))])
    return token


async def signed_in(token: str | None) -> bool:
    if not token:
        return False
    key = _digest(token)
    if _known.get(key, 0) > time.monotonic():
        return True
    _known.pop(key, None)
    if not await get_db().one("SELECT 1 AS ok FROM sessions WHERE token_hash=? AND expires_at > ?", (key, now_iso())):
        return False
    _known[key] = time.monotonic() + CACHE
    return True


async def register(name: str, email: str, password: str, setup_key: str) -> str:
    expected = get_settings().app_access_token
    if expected and not hmac.compare_digest(setup_key.encode(), expected.encode()):
        raise AppError("That setup key isn't right. It's APP_ACCESS_TOKEN in backend/.env.", "SETUP_KEY", 403)
    hashed = await asyncio.to_thread(hash_password, password)
    made = await get_db().execute("INSERT INTO account (id, name, email, password_hash, created_at, password_changed_at) VALUES (1,?,?,?,?,?) ON CONFLICT (id) DO NOTHING",
                                  (name, email, hashed, now_iso(), now_iso()))
    if not made.affected:
        raise AppError("This JobHunt already has an account. Sign in instead.", "ACCOUNT_EXISTS", 409)
    return await open_session()


async def _verify(password: str, stored: str | None) -> bool:
    """Checks a password, pausing after repeated mistakes. Takes as long for an unknown email as for a known one."""
    now = time.monotonic()
    _failures[:] = [t for t in _failures if now - t < WAIT]
    if len(_failures) >= FREE_TRIES:
        raise AppError(f"Too many wrong tries. Wait {int(WAIT - (now - _failures[0])) + 1} seconds, then try again.", "TOO_MANY_TRIES", 429)
    _failures.append(now)  # counted before the slow check, so parallel guesses can't slip past
    ok = await asyncio.to_thread(check_password, password, stored or "00" * 16 + "$" + "00" * 32)
    if ok and stored:
        _failures.clear()
        return True
    return False


async def login(email: str, password: str) -> str:
    row = await account()
    match = bool(row) and row["email"].casefold() == email.strip().casefold()
    if not await _verify(password, row["password_hash"] if match else None):
        raise AppError("That email and password don't match.", "WRONG_LOGIN", 401)
    return await open_session()


async def logout(token: str | None) -> None:
    if token:
        _known.pop(_digest(token), None)
        await get_db().execute("DELETE FROM sessions WHERE token_hash=?", (_digest(token),))


async def set_password(password: str) -> None:
    """Changes the password and signs every device out."""
    hashed = await asyncio.to_thread(hash_password, password)
    await get_db().transaction([("UPDATE account SET password_hash=?, password_changed_at=? WHERE id=1", (hashed, now_iso())), ("DELETE FROM sessions", ())])
    _known.clear()


async def change_password(current: str, new: str) -> str:
    row = await account()
    if not row or not await _verify(current, row["password_hash"]):
        raise AppError("Your current password isn't right.", "WRONG_PASSWORD", 403)
    await set_password(new)
    return await open_session()
