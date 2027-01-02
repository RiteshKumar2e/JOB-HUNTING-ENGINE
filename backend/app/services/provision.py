"""Creates and removes one Turso database per account, through the Turso Platform API."""
from __future__ import annotations

import secrets

import httpx

from ..config import get_settings
from ..errors import AppError

API = "https://api.turso.tech/v1/organizations/"
transport: httpx.AsyncBaseTransport | None = None  # tests replace this


async def _call(method: str, path: str, **kw) -> dict:
    s = get_settings()
    if not (s.turso_api_token and s.turso_org):
        raise AppError("New accounts need TURSO_API_TOKEN and TURSO_ORG in backend/.env", "PROVISIONING_NOT_CONFIGURED", 503)
    try:
        async with httpx.AsyncClient(timeout=60, transport=transport) as http:
            resp = await http.request(method, f"{API}{s.turso_org}{path}", headers={"Authorization": f"Bearer {s.turso_api_token}"}, **kw)
    except httpx.HTTPError as exc:
        raise AppError("Turso couldn't be reached. Try again in a minute.", "PROVISIONING_FAILED", 503) from exc
    if method == "DELETE" and resp.status_code == 404:
        return {}
    if resp.status_code >= 400:
        raise AppError(f"Turso refused to do that (HTTP {resp.status_code})", "PROVISIONING_FAILED", 502)
    return resp.json() if resp.content else {}


async def create() -> tuple[str, str, str]:
    """(name, url, token) of a new, empty database. The token opens only this database."""
    name = f"jobhunt-{secrets.token_hex(8)}"
    made = await _call("POST", "/databases", json={"name": name, "group": get_settings().turso_group})
    try:
        token = (await _call("POST", f"/databases/{name}/auth/tokens"))["jwt"]
    except AppError:
        await remove(name)
        raise
    return name, f"libsql://{made['database']['Hostname']}", token


async def remove(name: str) -> None:
    await _call("DELETE", f"/databases/{name}")
