"""Lets one person's phone app reach this backend over their own network.

The code is shown once, when it is made. Only its hash is stored, so making a new one ends the old one."""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import secrets
import socket
from urllib.parse import urlencode

from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel

from ..config import get_settings
from ..db import audit, get_setting, now_iso, set_setting
from ..tenant import account_id

KEY = "phone"
_cache: dict | None = None  # asked on every request from the phone, so not read from Turso each time


async def _state() -> dict:
    global _cache
    if get_settings().multi_user:
        return await get_setting(KEY, {}) or {}
    if _cache is None:
        _cache = await get_setting(KEY, {}) or {}
    return _cache


def forget_cache() -> None:
    global _cache
    _cache = None


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


async def paired() -> bool:
    return bool((await _state()).get("hash"))


async def allows(code: str) -> bool:
    saved = (await _state()).get("hash")
    return bool(saved and code) and hmac.compare_digest(saved, _hash(code))


def network_address() -> str | None:
    """This computer's address on its network. Connecting a UDP socket sends nothing."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))
            ip = s.getsockname()[0]
        except OSError:
            return None
    return None if ip.startswith(("127.", "0.")) else ip


async def _listening(ip: str, port: int) -> bool:
    try:
        _, writer = await asyncio.wait_for(asyncio.open_connection(ip, port), 1)
    except (OSError, asyncio.TimeoutError):
        return False
    writer.close()
    return True


async def status(port: int) -> dict:
    if get_settings().multi_user:
        return {"paired_at": (await _state()).get("created_at"), "address": get_settings().frontend_origin, "reachable": True, "port": port}
    ip = network_address()
    return {"paired_at": (await _state()).get("created_at"), "address": f"http://{ip}:{port}" if ip else None, "reachable": bool(ip) and await _listening(ip, port), "port": port}


def qr(text: str) -> list[str]:
    """Rows of 0 and 1."""
    code = QRCode(None, QRErrorCorrectLevel.M)
    code.addData(text)
    code.make()
    n = code.getModuleCount()
    return ["".join("1" if code.isDark(r, c) else "0" for c in range(n)) for r in range(n)]


async def pair(port: int) -> dict:
    code = secrets.token_urlsafe(24)
    await _save({"hash": _hash(code), "created_at": now_iso()})
    await audit("phone.paired", "phone")
    now = await status(port)
    return {**now, "code": code, "qr": qr("jobhunt://connect?" + urlencode({"url": now["address"] or "", "code": code}))}


async def unpair() -> None:
    await _save({})
    await audit("phone.unpaired", "phone")


async def _save(value: dict) -> None:
    global _cache
    await set_setting(KEY, value)
    if get_settings().multi_user:
        from .accounts import save_phone
        await save_phone(account_id(), value.get("hash"))
    else:
        _cache = value
