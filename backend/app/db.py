"""Turso access over the official libSQL HTTP protocol (POST /v2/pipeline).

Each call opens and closes its own server-side stream, so there is no long-lived
connection to expire. There is deliberately no local database fallback.
"""
from __future__ import annotations

import asyncio
import base64
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Sequence

import httpx

from . import tenant
from .config import get_settings
from .errors import AppError

MIGRATIONS = Path(__file__).parent / "migrations"
Statement = tuple[str, Sequence[Any]]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


def _encode(v: Any) -> dict:
    if v is None:
        return {"type": "null"}
    if isinstance(v, (bool, int)):
        return {"type": "integer", "value": str(int(v))}
    if isinstance(v, float):
        return {"type": "float", "value": v}
    if isinstance(v, (bytes, bytearray)):
        return {"type": "blob", "base64": base64.b64encode(v).decode()}
    if isinstance(v, (dict, list)):
        v = dumps(v)
    return {"type": "text", "value": str(v)}


def _decode(v: dict) -> Any:
    kind = v["type"]
    if kind == "null":
        return None
    if kind == "integer":
        return int(v["value"])
    if kind == "blob":
        raw = v["base64"]
        return base64.b64decode(raw + "=" * (-len(raw) % 4))
    return v["value"]


class DatabaseError(AppError):
    def __init__(self, message: str, code: str = "DATABASE_ERROR", status: int = 502):
        super().__init__(message, code, status)


class Result(list):
    """Rows as dicts, plus write metadata."""

    affected: int = 0
    last_id: int | None = None

    @classmethod
    def parse(cls, raw: dict) -> "Result":
        names = [c["name"] for c in raw.get("cols", [])]
        out = cls({n: _decode(v) for n, v in zip(names, row)} for row in raw.get("rows", []))
        out.affected = raw.get("affected_row_count", 0)
        rowid = raw.get("last_insert_rowid")
        out.last_id = int(rowid) if rowid is not None else None
        return out


class Database:
    def __init__(self, url: str, token: str = "", transport: httpx.AsyncBaseTransport | None = None):
        self.configured = bool(url)
        base = url.strip().rstrip("/")
        if base.startswith("libsql://"):
            base = "https://" + base[len("libsql://"):]
        if base and not base.startswith(("https://", "http://")):
            raise ValueError("TURSO_DATABASE_URL must start with libsql:// or https://")
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        self._http = httpx.AsyncClient(base_url=base, headers=headers, timeout=30, transport=transport) if base else None

    async def close(self) -> None:
        if self._http:
            await self._http.aclose()

    async def _pipeline(self, requests: list[dict]) -> list[dict]:
        if not self._http:
            raise DatabaseError("Turso isn't configured. Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in backend/.env "
                                "and restart the backend.", "DATABASE_NOT_CONFIGURED", 503)
        reading = all(r["type"] == "execute" and r["stmt"]["sql"].lstrip()[:6].upper() == "SELECT" for r in requests)
        for attempt in range(3):
            try:
                resp = await self._http.post("/v2/pipeline", json={"requests": [*requests, {"type": "close"}]})
                break
            except httpx.HTTPError as exc:
                # A write is repeated only when it never left this computer, so it can't happen twice.
                if attempt == 2 or not (reading or isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout))):
                    raise DatabaseError(f"Could not reach Turso ({type(exc).__name__})", "DATABASE_UNREACHABLE", 503) from exc
                await asyncio.sleep(0.3 * (attempt + 1))
        if resp.status_code in (401, 403):
            raise DatabaseError("Turso rejected the auth token", "DATABASE_AUTH", 503)
        if resp.status_code != 200:
            raise DatabaseError(f"Turso returned HTTP {resp.status_code}")
        results = resp.json()["results"]
        for r in results:
            if r["type"] == "error":
                raise DatabaseError(r["error"].get("message", "query failed"))
        return [r["response"] for r in results[:-1]]

    @staticmethod
    def _stmt(sql: str, args: Sequence[Any] = ()) -> dict:
        return {"sql": sql, "args": [_encode(a) for a in args], "want_rows": True}

    async def execute(self, sql: str, args: Sequence[Any] = ()) -> Result:
        out = await self._pipeline([{"type": "execute", "stmt": self._stmt(sql, args)}])
        return Result.parse(out[0]["result"])

    async def one(self, sql: str, args: Sequence[Any] = ()) -> dict | None:
        rows = await self.execute(sql, args)
        return rows[0] if rows else None

    async def many(self, statements: Iterable[Statement]) -> list[Result]:
        """Several independent reads in one round trip."""
        reqs = [{"type": "execute", "stmt": self._stmt(s, a)} for s, a in statements]
        return [Result.parse(r["result"]) for r in await self._pipeline(reqs)] if reqs else []

    async def transaction(self, statements: Iterable[Statement]) -> list[Result]:
        """All statements commit together or not at all."""
        stmts = list(statements)
        if not stmts:
            return []
        steps: list[dict] = [{"stmt": {"sql": "BEGIN IMMEDIATE"}}]
        for sql, args in [*stmts, ("COMMIT", ())]:
            steps.append({"stmt": self._stmt(sql, args), "condition": {"type": "ok", "step": len(steps) - 1}})
        commit = len(steps) - 1
        steps.append({"stmt": {"sql": "ROLLBACK"},
                      "condition": {"type": "and", "conds": [{"type": "ok", "step": 0},
                                                             {"type": "not", "cond": {"type": "ok", "step": commit}}]}})
        result = (await self._pipeline([{"type": "batch", "batch": {"steps": steps}}]))[0]["result"]
        for err in result["step_errors"][: commit + 1]:
            if err:
                raise DatabaseError(err.get("message", "transaction failed"))
        return [Result.parse(r) for r in result["step_results"][1:commit]]

    async def migrate(self, folder: Path = MIGRATIONS) -> list[str]:
        await self.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)")
        done = {r["name"] for r in await self.execute("SELECT name FROM schema_migrations")}
        applied = []
        for path in sorted(folder.glob("*.sql")):
            if path.name in done:
                continue
            script = path.read_text(encoding="utf-8")
            stamp = f"INSERT INTO schema_migrations VALUES ('{path.name}', '{now_iso()}');"
            await self._pipeline([{"type": "sequence", "sql": f"BEGIN;\n{script}\n{stamp}\nCOMMIT;"}])
            applied.append(path.name)
        return applied


_db: Database | None = None


def get_db() -> Database:
    global _db
    s = get_settings()
    if s.multi_user:
        mine = tenant.current.get()
        if not mine:
            raise AppError("Sign in to continue", "SIGN_IN", 401)
        return mine.db
    if _db is None:
        _db = Database(s.turso_database_url, s.turso_auth_token)
    return _db


def set_db(db: Database | None) -> None:
    global _db
    _db = db


async def audit(action: str, entity: str = "", entity_id: Any = "", detail: Any = None) -> None:
    await get_db().execute("INSERT INTO audit_log(at, action, entity, entity_id, detail) VALUES (?,?,?,?,?)",
                           (now_iso(), action, entity, str(entity_id), dumps(detail or {})))


async def get_setting(key: str, default: Any = None) -> Any:
    row = await get_db().one("SELECT value FROM settings WHERE key=?", (key,))
    return json.loads(row["value"]) if row else default


async def set_setting(key: str, value: Any) -> None:
    await get_db().execute("INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                           (key, dumps(value)))
