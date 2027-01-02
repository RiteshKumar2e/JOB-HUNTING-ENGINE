"""Accounts, sessions and which database belongs to whom. Used only with MULTI_USER."""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta, timezone

from ..config import BACKEND_DIR, get_settings
from ..db import Database, dumps, now_iso
from ..errors import AppError
from ..security import decrypt, encrypt
from ..tenant import Tenant, acting_as
from . import mail, provision

log = logging.getLogger("jobhunt.accounts")
MIGRATIONS = BACKEND_DIR / "app" / "migrations_accounts"
SESSION_DAYS = 30
PLANS = {"free": {"label": "Free", "daily_prepare": 5}}
SIGN_IN = AppError("Sign in to continue", "SIGN_IN", 401)
WRONG = "That email and password don't match"
_db: Database | None = None
_background: set[asyncio.Task] = set()
_open: dict[int, Tenant] = {}
_locks: dict[int, asyncio.Lock] = {}


def control() -> Database:
    """The database that holds accounts. It never holds anyone's job data."""
    global _db
    if _db is None:
        s = get_settings()
        if not s.accounts_database_url:
            raise AppError("MULTI_USER needs ACCOUNTS_DATABASE_URL in backend/.env", "DATABASE_NOT_CONFIGURED", 503)
        _db = Database(s.accounts_database_url, s.accounts_auth_token)
    return _db


async def setup() -> None:
    await control().migrate(MIGRATIONS)


async def close() -> None:
    global _db
    for t in _open.values():
        await t.db.close()
    _open.clear()
    _locks.clear()
    if _db:
        await _db.close()
    _db = None


def _later(**kw) -> str:
    return (datetime.now(timezone.utc) + timedelta(**kw)).isoformat(timespec="seconds")


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024 * 1024)


async def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}${(await asyncio.to_thread(_scrypt, password, salt)).hex()}"


async def check_password(password: str, stored: str | None) -> bool:
    salt, _, want = (stored or f"{'00' * 16}$").partition("$")
    got = await asyncio.to_thread(_scrypt, password, bytes.fromhex(salt))  # the same work for an unknown address
    return bool(want) and hmac.compare_digest(got.hex(), want)


async def event(action: str, account: int | None = None) -> None:
    await control().execute("INSERT INTO events(at,account_id,action) VALUES (?,?,?)", (now_iso(), account, action))


async def slow_down(key: str, most: int, minutes: int) -> None:
    """Counts a try and refuses when there have been too many."""
    db, since = control(), _later(minutes=-minutes)
    key = _hash(key)
    await db.execute("DELETE FROM attempts WHERE at < ?", (_later(days=-1),))
    await db.execute("INSERT INTO attempts VALUES (?,?)", (key, now_iso()))
    if (await db.one("SELECT COUNT(*) AS n FROM attempts WHERE key=? AND at>=?", (key, since)))["n"] > most:
        raise AppError(f"Too many tries. Wait {minutes} minutes, then try again.", "TOO_MANY_TRIES", 429)


def in_background(work) -> None:
    async def quietly():
        try:
            await work
        except AppError as exc:
            log.error("background email failed: %s", exc.code)
    task = asyncio.create_task(quietly())
    _background.add(task)
    task.add_done_callback(_background.discard)


# ---- joining and signing in ----

async def _link(account: int, kind: str, hours: int) -> str:
    token = secrets.token_urlsafe(32)
    await control().transaction([("DELETE FROM links WHERE account_id=? AND kind=?", (account, kind)), ("INSERT INTO links VALUES (?,?,?,?)", (_hash(token), account, kind, _later(hours=hours)))])
    # After the #, so it never reaches a server log or another site.
    return f"{get_settings().frontend_origin}/{'verify' if kind == 'verify' else 'reset-password'}#{token}"


async def _use_link(token: str, kind: str) -> int:
    row = await control().one("DELETE FROM links WHERE hash=? AND kind=? RETURNING account_id, expires_at", (_hash(token), kind))
    if not row or row["expires_at"] < now_iso():
        raise AppError("This link has expired or was already used. Ask for a new one.", "LINK_EXPIRED", 410)
    return row["account_id"]


async def register(name: str, email: str, password: str, ip: str) -> None:
    """Says the same whether or not the address is taken, so nobody can test who has an account."""
    s, db = get_settings(), control()
    if not s.mail_configured:
        raise AppError("New accounts aren't open yet. This installation can't send the email that verifies an address.", "MAIL_NOT_CONFIGURED", 503)
    await slow_down(f"register:{ip}", 5, 60)
    hashed = await hash_password(password)
    made = await db.execute("INSERT INTO accounts(email,name,password,created_at) VALUES (?,?,?,?) ON CONFLICT(email) DO NOTHING", (email, name, hashed, now_iso()))
    if made.affected:
        await event("registered", made.last_id)
        await mail.send(email, "Verify your email for JobHunt", f"Hello {name},\n\nOpen this link to finish making your JobHunt account. It works for 24 hours.\n\n{await _link(made.last_id, 'verify', 24)}\n\nIf you didn't ask for this, ignore this email.")
        return
    old = await db.one("SELECT id, verified_at FROM accounts WHERE email=?", (email,))
    if old["verified_at"]:
        await mail.send(email, "You already have a JobHunt account", f"Someone tried to make a JobHunt account with this address, which already has one.\n\nSign in: {s.frontend_origin}/login\nForgot the password: {s.frontend_origin}/forgot-password\n\nIf this wasn't you, nothing has changed.")
    else:  # not the newly typed password: whoever reads this mailbox should choose it
        await mail.send(email, "Finish your JobHunt account", f"Choose a password to finish making your account. The link works for 1 hour.\n\n{await _link(old['id'], 'reset', 1)}\n\nIf you didn't ask for this, ignore this email.")


async def verify(token: str) -> None:
    account = await _use_link(token, "verify")
    await control().execute("UPDATE accounts SET verified_at=? WHERE id=?", (now_iso(), account))
    await event("verified", account)


async def login(email: str, password: str, ip: str, device: str) -> str:
    await slow_down(f"login:{email}:{ip}", 8, 15)
    await slow_down(f"login:{ip}", 40, 15)
    row = await control().one("SELECT id, password, verified_at FROM accounts WHERE email=?", (email,))
    if not await check_password(password, row and row["password"]):
        await event("sign_in_failed", row and row["id"])
        raise AppError(WRONG, "WRONG_LOGIN", 401)
    if not row["verified_at"]:
        raise AppError("Open the link in the email we sent you first. To get a new one, choose Forgot password.", "NOT_VERIFIED", 403)
    token = secrets.token_urlsafe(32)
    await control().execute("INSERT INTO sessions VALUES (?,?,?,?,?)", (_hash(token), row["id"], device[:120], now_iso(), _later(days=SESSION_DAYS)))
    await event("signed_in", row["id"])
    return token


async def logout(token: str) -> None:
    await control().execute("DELETE FROM sessions WHERE hash=?", (_hash(token),))


async def forgot(email: str, ip: str) -> None:
    await slow_down(f"forgot:{ip}", 10, 60)
    await slow_down(f"forgot:{email}", 3, 60)
    if not get_settings().mail_configured:
        raise AppError("This installation can't send email yet, so passwords can't be reset.", "MAIL_NOT_CONFIGURED", 503)
    row = await control().one("SELECT id FROM accounts WHERE email=?", (email,))
    if row:
        # In the background, so the reply takes as long for an address with no account.
        in_background(mail.send(email, "Choose a new JobHunt password", f"Open this link to choose a new password. It works for 1 hour.\n\n{await _link(row['id'], 'reset', 1)}\n\nIf you didn't ask for this, ignore this email. Your password stays the same."))


async def reset(token: str, password: str) -> None:
    """Also verifies the address, because the link came from that mailbox, and signs every device out."""
    hashed = await hash_password(password)
    account = await _use_link(token, "reset")
    await control().transaction([("UPDATE accounts SET password=?, verified_at=COALESCE(verified_at,?) WHERE id=?", (hashed, now_iso(), account)), ("DELETE FROM sessions WHERE account_id=?", (account,)), ("DELETE FROM phones WHERE account_id=?", (account,))])
    await event("password_reset", account)


async def change_password(account: int, old: str, new: str, keep: str) -> None:
    await confirm_password(account, old)
    await control().transaction([("UPDATE accounts SET password=? WHERE id=?", (await hash_password(new), account)), ("DELETE FROM sessions WHERE account_id=? AND hash<>?", (account, _hash(keep)))])
    await event("password_changed", account)


async def confirm_password(account: int, password: str) -> None:
    await slow_down(f"confirm:{account}", 8, 15)
    row = await control().one("SELECT password FROM accounts WHERE id=?", (account,))
    if not await check_password(password, row and row["password"]):
        raise AppError("That isn't your current password", "WRONG_PASSWORD", 403)


# ---- who is asking ----

async def from_session(token: str) -> dict:
    row = await control().one("SELECT a.*, s.expires_at FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.hash=? AND s.expires_at>? AND a.verified_at IS NOT NULL", (_hash(token), now_iso())) if token else None
    if not row:
        raise SIGN_IN
    return row


async def from_phone(code: str) -> dict:
    row = await control().one("SELECT a.* FROM phones p JOIN accounts a ON a.id=p.account_id WHERE p.hash=? AND a.verified_at IS NOT NULL", (_hash(code),)) if code else None
    if not row:
        raise AppError("This phone isn't connected any more. Connect it again from Settings on the website.", "ACCESS_TOKEN_REQUIRED", 401)
    return row


async def save_phone(account: int, hashed: str | None) -> None:
    await control().transaction([("DELETE FROM phones WHERE account_id=?", (account,)), *([("INSERT INTO phones VALUES (?,?)", (account, hashed))] if hashed else [])])


def is_admin(email: str) -> bool:
    return email in get_settings().admins


async def open_tenant(row: dict) -> Tenant:
    """This account's own database, made and prepared the first time it's needed."""
    account = row["id"]
    if account in _open:
        return _open[account]
    async with _locks.setdefault(account, asyncio.Lock()):
        if account in _open:
            return _open[account]
        row = await control().one("SELECT * FROM accounts WHERE id=?", (account,))
        if not row:
            raise SIGN_IN
        s, owner = get_settings(), row["email"] == get_settings().owner_email.lower()
        if owner and s.turso_database_url:
            db = Database(s.turso_database_url, s.turso_auth_token)  # the owner keeps what they had before accounts
        else:
            if not row["database_url"]:
                name, url, token = await provision.create()
                await control().execute("UPDATE accounts SET database_name=?, database_url=?, database_secret=? WHERE id=?", (name, url, encrypt(token), account))
                row = {**row, "database_url": url, "database_secret": encrypt(token)}
            db = Database(row["database_url"], decrypt(row["database_secret"]))
        tenant = Tenant(account, row["email"], row["plan"], db)
        from .profile import seed
        from .tasks import tasks
        try:
            with acting_as(tenant):
                await db.migrate()
                await seed(own_files=owner)
                await tasks.recover()
        except BaseException:
            await db.close()
            raise
        _open[account] = tenant
        return tenant


# ---- the account page ----

async def me(account: int, token: str) -> dict:
    db = control()
    row = await db.one("SELECT email, name, plan, created_at FROM accounts WHERE id=?", (account,))
    found = await db.execute("SELECT hash, device, created_at FROM sessions WHERE account_id=? AND expires_at>? ORDER BY created_at DESC", (account, now_iso()))
    here = _hash(token)
    return {**row, "plan": {"name": row["plan"], **PLANS[row["plan"]]}, "admin": is_admin(row["email"]), "sessions": [{"id": s["hash"][:16], "device": s["device"], "created_at": s["created_at"], "here": s["hash"] == here} for s in found]}


async def end_sessions(account: int, which: str, token: str) -> None:
    """One session by its short id, or every other one."""
    if which == "others":
        await control().execute("DELETE FROM sessions WHERE account_id=? AND hash<>?", (account, _hash(token)))
    else:
        await control().execute("DELETE FROM sessions WHERE account_id=? AND substr(hash,1,16)=?", (account, which))


async def delete(tenant: Tenant, password: str) -> None:
    """Removes the account and its database. The owner's own database was there first, so it's left alone."""
    from .commands import tasks, worker
    account = tenant.account_id
    await confirm_password(account, password)
    await tasks.stop_all()
    await worker.forget()
    row = await control().one("SELECT database_name FROM accounts WHERE id=?", (account,))
    if row["database_name"]:
        from . import gmail
        await gmail.disconnect()
        await provision.remove(row["database_name"])  # first, so a failure here leaves the account able to try again
    await control().transaction([("DELETE FROM sessions WHERE account_id=?", (account,)), ("DELETE FROM links WHERE account_id=?", (account,)), ("DELETE FROM phones WHERE account_id=?", (account,)), ("DELETE FROM accounts WHERE id=?", (account,))])
    _open.pop(account, None)
    await tenant.db.close()
    await event("deleted")


# ---- running the service ----

async def paused() -> bool:
    return bool(await control().one("SELECT name FROM flags WHERE name='automation_paused'"))


async def pause(on: bool) -> None:
    await control().execute("INSERT OR IGNORE INTO flags VALUES ('automation_paused','1')" if on else "DELETE FROM flags WHERE name='automation_paused'")
    await event("automation_paused" if on else "automation_resumed")


async def everyone() -> list[dict]:
    return await control().execute("SELECT * FROM accounts WHERE verified_at IS NOT NULL AND (database_url IS NOT NULL OR email=?) ORDER BY id", (get_settings().owner_email.lower(),))


async def admin_report() -> dict:
    """Counts only. Nothing here comes from anyone's own database."""
    week, day = _later(days=-7), _later(days=-1)
    rows = await control().many([("SELECT COUNT(*) AS n FROM accounts", ()), ("SELECT COUNT(*) AS n FROM accounts WHERE verified_at IS NOT NULL", ()), ("SELECT COUNT(*) AS n FROM accounts WHERE created_at>=?", (week,)),
                                 ("SELECT COUNT(DISTINCT account_id) AS n FROM events WHERE action='signed_in' AND at>=?", (week,)), ("SELECT COUNT(*) AS n FROM events WHERE action='sign_in_failed' AND at>=?", (day,))])
    names = ("accounts", "verified", "new_this_week", "signed_in_this_week", "failed_sign_ins_today")
    s = get_settings()
    return {**{k: r[0]["n"] for k, r in zip(names, rows)}, "automation_paused": await paused(), "mail": s.mail_configured, "provisioning": bool(s.turso_api_token and s.turso_org), "gmail": s.gmail_configured}


async def export(tenant: Tenant) -> bytes:
    """Everything kept about this person, as one zip. Gmail access is left out because it's a key, not data."""
    import io
    import zipfile
    from . import exports
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name in ("tracker.xlsx", "master_profile.md", "answer_bank.md"):
            z.writestr(name, (await exports.file(name))[0])
        for table in ("profile", "answers", "jobs", "applications", "application_events", "searches", "drafts", "emails", "settings", "audit_log"):
            z.writestr(f"data/{table}.json", dumps([dict(r) for r in await tenant.db.execute(f"SELECT * FROM {table}")]))
        for r in await tenant.db.execute("SELECT id, filename FROM resumes"):
            pdf = await tenant.db.one("SELECT pdf FROM resumes WHERE id=?", (r["id"],))
            z.writestr(f"resumes/{r['id']} {''.join(c if c.isalnum() or c in ' ._-' else '_' for c in r['filename'])}.pdf", pdf["pdf"])
    return out.getvalue()
