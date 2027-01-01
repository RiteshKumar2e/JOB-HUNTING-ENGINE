"""SETUP, RUN, PREPARE 1,2, FILL 1, REVIEW, SUBMIT 1, TRACKER, STOP."""
from __future__ import annotations

import re

from ..db import audit
from ..errors import AppError, NeedsSetup
from . import applications, discovery, tracker
from .automation import worker
from .profile import checklist, load_automation, load_profile, require_confirmed
from .tasks import Progress, tasks

tasks.on_stop.append(worker.stop)
COMMAND = re.compile(r"(?i)^\s*(setup|run|prepare|fill|review|submit|tracker|stop)\b[\s:]*([\d\s,and&]*)$")


def parse(text: str) -> tuple[str, list[int]]:
    m = COMMAND.match(text)
    if not m:
        raise AppError("Commands: SETUP, RUN, PREPARE 1,2, FILL 1, REVIEW 1, SUBMIT 1, TRACKER, STOP", "UNKNOWN_COMMAND")
    name, numbers = m[1].upper(), [int(n) for n in re.findall(r"\d+", m[2])]
    if name in ("PREPARE", "FILL", "SUBMIT") and not numbers:
        raise AppError(f"Which one? For example {name} 1" + (". SUBMIT always needs a number, so that you approve each application" if name == "SUBMIT" else ""), "NUMBER_NEEDED")
    if name == "FILL" and len(numbers) > 1:
        raise AppError("FILL works on one form at a time, so you can check it", "ONE_AT_A_TIME")
    return name, numbers


async def _applications(numbers: list[int]) -> list[dict]:
    out = []
    for n, job_id in zip(numbers, await discovery.numbers_to_jobs(numbers)):
        app = await tracker.for_job(job_id)
        if not app or not app["resume_id"]:
            raise NeedsSetup(f"Number {n} isn't prepared yet. Type PREPARE {n}.")
        out.append(app)
    return out


async def start_run(company_ids: list[int] | None = None) -> int:
    await require_confirmed()
    return await tasks.start("RUN", lambda p: discovery.run_search(p, company_ids=company_ids))


async def start_prepare(job_ids: list[int], track: str | None = None) -> int:
    await require_confirmed()

    async def work(progress: Progress):
        done, failed = [], []
        for i, job_id in enumerate(job_ids, 1):
            await progress(f"Preparing {i} of {len(job_ids)}")
            try:
                app = await applications.prepare(job_id, progress, track=track)
                waiting = [f["label"] for f in app["fields"] if f["status"] == "NEEDS YOU"]
                done.append({"application_id": app["id"], "job": f"{app['title']} at {app['company']}", "status": app["status"], "needs_you": waiting})
                await progress(f"{app['company']}: resume v{app['resume_version']} ready" + (f", {len(waiting)} answers need you" if waiting else ""))
            except AppError as exc:
                failed.append({"job_id": job_id, "error": exc.message})
                await progress(exc.message, "error")
                if exc.code == "DAILY_LIMIT":
                    break
        if not done:
            raise AppError("; ".join(f["error"] for f in failed))
        return {"prepared": done, "failed": failed}

    return await tasks.start("PREPARE " + ",".join(map(str, job_ids)), work)


async def _allowed(permission: str, action: str) -> None:
    if not getattr(await load_automation(), permission):
        raise AppError(f"{action} is switched off in Settings, under Automation", "NOT_PERMITTED", 403)


async def start_fill(app_id: int) -> int:
    await _allowed("fill_forms", "Filling forms")
    return await tasks.start(f"FILL {app_id}", lambda p: applications.fill(app_id, p))


async def start_submit(items: list[tuple[int, str | None]], via_command: bool = False) -> int:
    await _allowed("submit_approved", "Submitting")

    async def work(progress: Progress):
        out = []
        for app_id, token in items:
            res = await applications.submit(app_id, token, via_command=via_command)
            await progress(f"{res['job']}: " + (f"confirmed. “{res['confirmation']}”" if res["outcome"] == "CONFIRMED" else res["message"]), "info" if res["outcome"] == "CONFIRMED" else "warning")
            out.append(res)
        return {"results": out}

    return await tasks.start("SUBMIT " + ",".join(str(a) for a, _ in items), work)


async def execute(text: str) -> dict:
    name, numbers = parse(text)
    await audit("command", "command", name, {"text": text.strip()[:80]})
    if name == "STOP":
        stopped = await tasks.stop_all()
        return {"command": name, "message": f"Stopped: {', '.join(stopped)}" if stopped else "Nothing was running"}
    if name == "SETUP":
        profile, confirmed = await load_profile()
        items = checklist(profile)
        missing = [i["label"] for i in items if not i["done"]]
        return {"command": name, "goto": "/profile", "checklist": items, "message": ("Setup is complete." if confirmed and not missing else "Still missing: " + ", ".join(missing) if missing else "Everything is filled in. Read it and confirm.")}
    if name == "TRACKER":
        o = await tracker.overview()
        return {"command": name, "goto": "/tracker", "overview": o, "message": f"{len(o['applied_this_week'])} applied this week, {len(o['follow_ups_due'])} follow-ups due, {len(o['interviews'])} interviews"}
    if name == "RUN":
        return {"command": name, "task_id": await start_run(), "message": "Searching"}
    if name == "PREPARE":
        return {"command": name, "task_id": await start_prepare(await discovery.numbers_to_jobs(numbers)), "message": "Preparing"}
    if name == "FILL":
        app = (await _applications(numbers))[0]
        return {"command": name, "task_id": await start_fill(app["id"]), "goto": f"/review/{app['id']}", "message": f"Filling {app['company']}"}
    if name == "REVIEW":
        if numbers:
            app = (await _applications(numbers))[0]
            return {"command": name, "goto": f"/review/{app['id']}", "message": f"Review card: {app['title']} at {app['company']}"}
        return {"command": name, "goto": "/review", "message": "Applications ready for review"}
    apps = await _applications(numbers)
    for a in apps:  # refuse the whole command if any card hasn't been read
        if a["status"] != "READY FOR REVIEW" or not a["review_shown_at"]:
            raise AppError(f"Open the review card for {a['title']} at {a['company']} first. Nothing was submitted.", "NOT_REVIEWED", 409)
    return {"command": name, "task_id": await start_submit([(a["id"], None) for a in apps], via_command=True), "goto": f"/review/{apps[0]['id']}", "message": "Submitting what you approved"}
