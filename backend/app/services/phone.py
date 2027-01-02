"""Lets one person's phone app reach this backend over their own network.

The backend prints the address and code in its terminal each time it starts. The code stays the same until a new
one is made or the phone is disconnected in Settings. The database holds only its hash; the code itself is kept in
a private file on this computer, so that it can be printed again."""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import secrets
import socket
import sys
from urllib.parse import urlencode

from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel

from ..config import BACKEND_DIR, get_settings
from ..db import audit, get_setting, now_iso, set_setting
from ..errors import AppError
from ..tenant import account_id

KEY = "phone"
CODE_FILE = BACKEND_DIR / "private" / "phone-code.txt"
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"  # nothing that looks like something else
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


def _plain(code: str) -> str:
    """Typed on a phone: capitals, spaces and dashes don't matter."""
    return "".join(c for c in code.lower() if c.isalnum())


def _new_code() -> str:
    if get_settings().multi_user:
        return secrets.token_urlsafe(24)
    code = "".join(secrets.choice(LETTERS) for _ in range(8))
    return f"{code[:4]}-{code[4:]}"


def _stored_hash(code: str) -> str:
    return _hash(code if get_settings().multi_user else _plain(code))


async def paired() -> bool:
    return bool((await _state()).get("hash"))


async def allows(code: str) -> bool:
    saved = (await _state()).get("hash")
    # The code as sent is for phones connected before codes became short.
    return bool(saved and code) and any(hmac.compare_digest(saved, h) for h in (_hash(_plain(code)), _hash(code)))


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
    code = _new_code()
    await _save({"hash": _stored_hash(code), "created_at": now_iso()})
    _keep(code)
    await audit("phone.paired", "phone")
    now = await status(port)
    return {**now, "code": code, "qr": qr("jobhunt://connect?" + urlencode({"url": now["address"] or "", "code": code}))}


async def unpair() -> None:
    await _save({})
    _keep(None)
    await audit("phone.unpaired", "phone")


def _keep(code: str | None) -> None:
    if get_settings().multi_user:
        return
    try:
        if code is None:
            CODE_FILE.unlink(missing_ok=True)
        else:
            CODE_FILE.parent.mkdir(parents=True, exist_ok=True)
            CODE_FILE.write_text(code, encoding="utf-8")
    except OSError:
        pass  # the code still works, and the next start makes a new one


async def code_for_start(port: int) -> str:
    """The code to print: the one in use, or a new one if there is none or this computer no longer has it."""
    try:
        code = CODE_FILE.read_text(encoding="utf-8").strip()
    except (OSError, UnicodeDecodeError):
        code = ""
    return code if await allows(code) else (await pair(port))["code"]


def _served_port() -> int | None:
    """The port uvicorn was started with, or None when something else, such as a test, runs the app."""
    if "uvicorn" not in sys.argv[0].lower():
        return None
    for i, a in enumerate(sys.argv):
        value = a[7:] if a.startswith("--port=") else sys.argv[i + 1] if a == "--port" and i + 1 < len(sys.argv) else ""
        if value.isdigit():
            return int(value)
    return 8000


async def announce() -> None:
    """Prints what to type in the app, once the backend answers on the network."""
    port = _served_port()
    if port is None or get_settings().multi_user:
        return
    try:
        for _ in range(10):
            await asyncio.sleep(1)
            now = await status(port)
            if now["reachable"]:
                lines = [f"Address:  {now['address'].removeprefix('http://')}", f"Code:     {await code_for_start(port)}", "Keep the phone on this Wi-Fi, and the code to yourself."]
                break
        else:
            lines = ["This computer isn't on a network, so a phone can't connect." if not now["address"] else f"To use the phone app, start with: --host 0.0.0.0 --port {port}"]
    except AppError as exc:
        lines = [f"The phone app can't connect yet: {exc.message}"]
    print("\n".join(["", "=" * 58, "  JOBHUNT PHONE APP", *(f"  {x}" for x in lines), "=" * 58, ""]), flush=True)


async def _save(value: dict) -> None:
    global _cache
    await set_setting(KEY, value)
    if get_settings().multi_user:
        from .accounts import save_phone
        await save_phone(account_id(), value.get("hash"))
    else:
        _cache = value
