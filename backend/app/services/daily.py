"""The daily run: search, prepare the best matches, fill their forms. It never submits.

It starts by itself once a day at the chosen time, or as soon as the backend is running after that time.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from ..config import get_settings
from ..db import get_db, get_setting, now_iso, set_setting
from ..errors import AppError
from ..schemas import AutomationPrefs
from ..tenant import acting_as
from . import accounts, applications, discovery
from .automation import Paused
from .forms import NEEDS
from .profile import load_automation, load_prefs, load_profile
from .tasks import Progress, tasks
from .tracker import app_out, SELECT

log = logging.getLogger("jobhunt.daily")
TICK = 60
ATTEMPTS = 3
AT_ONCE = 3  # daily runs going on at the same time, across all accounts
RETRY_AFTER = timedelta(minutes=15)
cut_short = ""  # why runs are being ended, when it wasn't the user pressing Stop


def local_now() -> datetime:
    return datetime.now(ZoneInfo(get_settings().timezone))


async def state() -> dict:
    """{date, attempts, status, started_at, finished_at, error, result} of the latest daily run."""
    return await get_setting("daily_run", {})


def is_due(prefs: AutomationPrefs, last: dict, now: datetime) -> bool:
    if not prefs.daily_run or now.strftime("%H:%M") < prefs.daily_time:
        return False
    if last.get("date") != now.date().isoformat():
        return True
    if last["status"] in ("DONE", "STOPPED") or last["attempts"] >= ATTEMPTS:
        return False
    return now - datetime.fromisoformat(last["started_at"]) >= RETRY_AFTER


async def candidates(min_score: float) -> list[int]:
    """Open jobs worth preparing that haven't been started, best first."""
    rows = await get_db().execute(
        "SELECT j.id FROM jobs j LEFT JOIN applications a ON a.job_id=j.id WHERE j.state='OPEN' AND j.score>=? AND TRIM(j.description)<>'' "
        "AND j.flags NOT LIKE '%SCAM RISK%' AND j.flags NOT LIKE '%ALREADY APPLIED%' AND j.flags NOT LIKE '%\"OLD\"%' "
        "AND (a.id IS NULL OR (a.status IN ('DISCOVERED','SHORTLISTED') AND a.prepared_at IS NULL)) ORDER BY j.score DESC, j.posted_at DESC LIMIT 30", (min_score,))
    return [r["id"] for r in rows]


async def to_fill(limit: int) -> list[dict]:
    """Prepared applications with every answer ready and a form that can be filled."""
    rows = await get_db().execute(f"{SELECT} WHERE a.status='PREPARED' AND j.state='OPEN' AND j.route='FORM' AND a.resume_id IS NOT NULL AND a.submit_attempted_at IS NULL ORDER BY j.score DESC LIMIT 30")
    return [a for a in map(app_out, rows) if not any(f["status"] == NEEDS for f in a["fields"])][:limit]


async def run(progress: Progress) -> dict:
    prefs, limit = await load_automation(), (await load_prefs()).daily_prepare_limit
    out: dict = {"matches": 0, "new": 0, "prepared": [], "needs_you": [], "filled": [], "problems": []}
    found = await discovery.run_search(progress)
    out.update(matches=found["matches"], new=found["new"])

    if prefs.auto_prepare:
        room = max(0, limit - await applications.prepared_today())
        tries = 0
        for job_id in await candidates(prefs.auto_min_score):
            if len(out["prepared"]) >= room or tries >= room * 2:
                break
            tries += 1
            try:
                app = await applications.prepare(job_id, progress)
            except AppError as exc:
                await progress(exc.message, "warning")
                if exc.code == "DAILY_LIMIT":
                    break
                out["problems"].append(exc.message)
                continue
            name = f"{app['title']} at {app['company']}"
            out["prepared"].append(name)
            if app["status"] == "NEEDS YOU":
                out["needs_you"].append(name)
            await progress(f"{name}: resume and answers ready")

    if prefs.auto_fill and prefs.fill_forms:
        for app in await to_fill(limit):
            name = f"{app['title']} at {app['company']}"
            try:
                await applications.fill(app["id"], progress)
                out["filled"].append(name)
            except AppError as exc:
                problem = f"{name}: {exc.message}"
                out["problems"].append(problem)
                await progress(problem, "warning")
                if isinstance(exc, Paused):
                    out["needs_you"].append(name)
                if exc.code == "BROWSER_UNAVAILABLE":
                    break
    await progress(f"Daily run finished. {len(out['prepared'])} prepared, {len(out['filled'])} filled and waiting for your review. Nothing was submitted.")
    return out


async def start(now: datetime | None = None) -> int:
    """Start the daily run now. Raises if other work is in the way."""
    now = now or local_now()
    last = await state()
    today = now.date().isoformat()
    record = {"date": today, "attempts": (last["attempts"] if last.get("date") == today else 0) + 1, "status": "RUNNING", "started_at": now.isoformat(timespec="seconds"), "finished_at": None, "error": None, "result": None}

    async def save(**changes) -> None:
        record.update(changes, finished_at=now_iso())
        await set_setting("daily_run", record)

    async def work(progress: Progress):
        await set_setting("daily_run", record)
        try:
            result = await run(progress)
        except asyncio.CancelledError:
            await save(status="INTERRUPTED" if cut_short else "STOPPED", error=cut_short or "Stopped by you")
            raise
        except Exception as exc:
            await save(status="FAILED", error=exc.message if isinstance(exc, AppError) else f"Unexpected error ({type(exc).__name__})")
            raise
        await save(status="DONE", result=result)
        return result

    return await tasks.start("DAILY", work)


async def tick(now: datetime | None = None) -> int | None:
    now = now or local_now()
    if tasks.mine() or not is_due(await load_automation(), await state(), now):
        return None
    _, confirmed = await load_profile()
    return await start(now) if confirmed else None


async def tick_everyone(now: datetime | None = None) -> None:
    """One account after another, each inside its own database. A few at a time, so the rest wait their turn."""
    if await accounts.paused():
        return
    for row in await accounts.everyone():
        if sum(name == "DAILY" for name, _ in tasks.running.values()) >= AT_ONCE:
            return
        try:
            with acting_as(await accounts.open_tenant(row)):
                await tick(now)
        except AppError as exc:
            log.warning("daily run for account %s not started: %s", row["id"], exc.message)
        except Exception:
            log.exception("daily run check failed for account %s", row["id"])


async def loop() -> None:
    while True:
        try:
            await (tick_everyone() if get_settings().multi_user else tick())
        except AppError as exc:
            log.warning("daily run not started: %s", exc.message)
        except Exception:
            log.exception("daily run check failed")
        await asyncio.sleep(TICK)


async def status() -> dict:
    """For the app: when it runs next, and how the last one went."""
    prefs, last, now = await load_automation(), await state(), local_now()
    _, confirmed = await load_profile()
    h, m = map(int, prefs.daily_time.split(":"))
    at = now.replace(hour=h, minute=m, second=0, microsecond=0)
    if at <= now and last.get("date") == now.date().isoformat() and not is_due(prefs, last, now + RETRY_AFTER):
        at += timedelta(days=1)
    return {"on": prefs.daily_run, "ready": bool(confirmed), "next_at": at.isoformat(timespec="seconds") if prefs.daily_run and confirmed else None, "last": last or None}
