from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from ..config import get_settings
from ..db import audit, get_db, now_iso
from ..errors import AppError, NotFound
from .jobs import rescore

STATUSES = ["DISCOVERED", "SHORTLISTED", "PREPARED", "NEEDS YOU", "READY FOR REVIEW", "SUBMITTED", "UNDER REVIEW", "ASSESSMENT", "INTERVIEW", "REJECTED", "OFFER", "WITHDRAWN", "CLOSED"]
BEFORE = {"DISCOVERED", "SHORTLISTED", "PREPARED", "NEEDS YOU", "READY FOR REVIEW"}
AFTER = {"SUBMITTED", "UNDER REVIEW", "ASSESSMENT", "INTERVIEW", "REJECTED", "OFFER", "WITHDRAWN"}
MOVES = {
    "DISCOVERED": {"SHORTLISTED", "PREPARED", "NEEDS YOU", "CLOSED"}, "SHORTLISTED": {"DISCOVERED", "PREPARED", "NEEDS YOU", "CLOSED"},
    "PREPARED": {"NEEDS YOU", "READY FOR REVIEW", "SHORTLISTED", "CLOSED"}, "NEEDS YOU": {"PREPARED", "READY FOR REVIEW", "SHORTLISTED", "CLOSED"},
    "READY FOR REVIEW": {"PREPARED", "NEEDS YOU", "CLOSED"}, "SUBMITTED": {"UNDER REVIEW", "ASSESSMENT", "INTERVIEW", "REJECTED", "OFFER", "WITHDRAWN", "CLOSED"},
    "UNDER REVIEW": {"SUBMITTED", "ASSESSMENT", "INTERVIEW", "REJECTED", "OFFER", "WITHDRAWN", "CLOSED"}, "ASSESSMENT": {"UNDER REVIEW", "INTERVIEW", "REJECTED", "OFFER", "WITHDRAWN", "CLOSED"},
    "INTERVIEW": {"UNDER REVIEW", "ASSESSMENT", "REJECTED", "OFFER", "WITHDRAWN", "CLOSED"}, "WITHDRAWN": {"UNDER REVIEW", "INTERVIEW", "CLOSED"},
    "REJECTED": {"UNDER REVIEW", "INTERVIEW", "CLOSED"}, "OFFER": {"INTERVIEW", "REJECTED", "WITHDRAWN", "CLOSED"}, "CLOSED": {"SHORTLISTED", "UNDER REVIEW"},
}
SELECT = ("SELECT a.*, j.company, j.title, j.location, j.url, j.apply_url, j.source, j.posted_at, j.score, j.route, r.version AS resume_version, r.filename AS resume_filename "
          "FROM applications a JOIN jobs j ON j.id=a.job_id LEFT JOIN resumes r ON r.id=a.resume_id")


def today() -> date:
    return datetime.now(ZoneInfo(get_settings().timezone)).date()



def day_start() -> str:
    """When today began, as the UTC text that stored times can be compared with."""
    zone = ZoneInfo(get_settings().timezone)
    return datetime.now(zone).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc).isoformat(timespec="seconds")


def add_working_days(start: date, days: int) -> date:
    d = start
    while days:
        d += timedelta(days=1)
        days -= d.weekday() < 5
    return d


def app_out(row: dict) -> dict:
    return {**row, "fields": json.loads(row["fields"]), "review": json.loads(row["review"]) if row["review"] else None, "follow_up_done": bool(row["follow_up_done"])}


async def get_application(app_id: int) -> dict:
    row = await get_db().one(f"{SELECT} WHERE a.id=?", (app_id,))
    if not row:
        raise NotFound("Application")
    return app_out(row)


async def for_job(job_id: int) -> dict | None:
    row = await get_db().one(f"{SELECT} WHERE a.job_id=?", (job_id,))
    return app_out(row) if row else None


async def ensure(job_id: int, status: str) -> dict:
    """The application for a job, created if needed. Each job can have only one."""
    db, now = get_db(), now_iso()
    res = await db.execute("INSERT INTO applications(job_id,status,created_at,updated_at) VALUES (?,?,?,?) ON CONFLICT(job_id) DO NOTHING", (job_id, status, now, now))
    app = await for_job(job_id)
    if res.affected:
        await db.execute("INSERT INTO application_events(application_id,at,to_status) VALUES (?,?,?)", (app["id"], now, status))
    return app


async def set_status(app_id: int, status: str, note: str = "") -> None:
    """SUBMITTED is refused here on purpose; only mark_submitted may set it from an unsent state."""
    app = await get_application(app_id)
    if app["status"] == status:
        return
    if status not in STATUSES:
        raise AppError("Unknown status")
    if status not in MOVES[app["status"]]:
        if status in AFTER and app["status"] in BEFORE:
            raise AppError("This application hasn't been submitted yet. Use SUBMIT, or “I submitted it myself”.", "NOT_SUBMITTED", 409)
        raise AppError(f"Can't move from {app['status']} to {status}", "INVALID_TRANSITION", 409)
    if status == "UNDER REVIEW" and app["status"] == "CLOSED" and not app["applied_at"]:
        raise AppError("This application was never submitted", "NOT_SUBMITTED", 409)
    now = now_iso()
    await get_db().transaction([("UPDATE applications SET status=?, updated_at=? WHERE id=?", (status, now, app_id)),
                                ("INSERT INTO application_events(application_id,at,from_status,to_status,note) VALUES (?,?,?,?,?)", (app_id, now, app["status"], status, note))])


async def mark_submitted(app_id: int, via: str, confirmation: str, applied_on: date | None = None) -> dict:
    """via='engine' requires the site's own confirmation text; via='user' is the user saying they applied."""
    app = await get_application(app_id)
    if app["status"] in AFTER:
        raise AppError("This application is already submitted", "ALREADY_SUBMITTED", 409)
    if via == "engine" and not confirmation:
        raise AppError("No confirmation from the site, so this can't be recorded as submitted")
    day = applied_on or today()
    if day > today():
        raise AppError("The applied date can't be in the future")
    now = now_iso()
    await get_db().transaction([
        ("UPDATE applications SET status='SUBMITTED', submitted_via=?, confirmation=?, applied_at=?, follow_up_at=?, follow_up_done=0, updated_at=? WHERE id=?", (via, confirmation, day.isoformat(), add_working_days(day, 6).isoformat(), now, app_id)),
        ("INSERT INTO application_events(application_id,at,from_status,to_status,note) VALUES (?,?,?,?,?)", (app_id, now, app["status"], "SUBMITTED", "Confirmed by the site" if via == "engine" else "You reported applying yourself")),
    ])
    await audit("application.submitted", "application", app_id, {"via": via, "confirmation": confirmation})
    await rescore([app["job_id"]])
    return await get_application(app_id)


async def overview() -> dict:
    rows = [app_out(r) for r in await get_db().execute(f"{SELECT} WHERE a.status NOT IN ('DISCOVERED') ORDER BY a.updated_at DESC")]
    t = today()
    week = (t - timedelta(days=t.weekday())).isoformat()
    brief = lambda a: {k: a[k] for k in ("id", "job_id", "company", "title", "status", "applied_at", "follow_up_at", "recruiter")}
    waiting = {"SUBMITTED", "UNDER REVIEW"}
    return {"applied_this_week": [brief(a) for a in rows if (a["applied_at"] or "") >= week], "follow_ups_due": [brief(a) for a in rows if a["status"] in waiting and not a["follow_up_done"] and a["follow_up_at"] and a["follow_up_at"] <= t.isoformat()],
            "upcoming_follow_ups": [brief(a) for a in rows if a["status"] in waiting and not a["follow_up_done"] and a["follow_up_at"] and a["follow_up_at"] > t.isoformat()],
            "replies_waiting": [brief(a) for a in rows if a["status"] in waiting], "interviews": [brief(a) for a in rows if a["status"] == "INTERVIEW"]}


def follow_up_text(app: dict, name: str) -> tuple[str, str]:
    """Under 60 words."""
    when = date.fromisoformat(app["applied_at"])
    hello = f"Hi {app['recruiter'].split()[0]}," if app["recruiter"] else "Hello,"
    return (f"Following up: {app['title']}", f"{hello}\n\nI applied for the {app['title']} role at {app['company']} on {when.day} {when:%B} and I'm still very interested. Is there an update on the process, or anything else you need from me?\n\nThank you,\n{name}")
