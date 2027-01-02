from __future__ import annotations

import asyncio
import json
from datetime import date, datetime, timezone
from time import perf_counter
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, File, Query, Request, Response, UploadFile
from fastapi.responses import RedirectResponse
from pydantic import Field

from ..config import get_settings
from ..db import audit, get_db, get_setting, now_iso, set_setting
from ..errors import AppError, NotFound
from ..providers import PROVIDERS, Posting
from ..schemas import AutomationPrefs, Model, Profile, ScoringPrefs, Url
from ..services import accounts, analytics, answers, applications, commands, daily, discovery, exports, gmail, jobs, manual, phone, profile as profiles, resume_import, resumes, tracker
from ..services.resume_render import pdf_picture
from ..services.resume_builder import view_for, track_fit, wanted_skills
from ..services.tasks import task_out, tasks

router = APIRouter(prefix="/api")
MAX_UPLOAD = 8 * 1024 * 1024


@router.get("/health")
async def health():
    multi = get_settings().multi_user
    out = {"ok": True, "database": "ok", "message": "", "accounts": multi}
    try:
        await (accounts.control() if multi else get_db()).execute("SELECT 1")
    except AppError as exc:
        out.update(ok=False, database=exc.code, message=exc.message)
    return out


@router.get("/session")
async def session():
    """Answers only when the guard let the caller through."""
    return {"ok": True}


# ---- dashboard ----

@router.get("/dashboard")
async def dashboard():
    report = await analytics.report()
    top = await get_db().execute(f"SELECT {jobs.LIST_COLUMNS} FROM jobs j LEFT JOIN applications a ON a.job_id=j.id WHERE j.state='OPEN' AND j.score>=60 AND j.flags NOT LIKE '%SCAM RISK%' AND j.flags NOT LIKE '%ALREADY APPLIED%' AND j.flags NOT LIKE '%\"OLD\"%' "
                                 "AND (a.status IS NULL OR a.status IN ('DISCOVERED','SHORTLISTED')) ORDER BY j.score DESC LIMIT 6")
    day = tracker.day_start()
    new = await get_db().one("SELECT COUNT(*) AS n FROM jobs WHERE first_seen_at >= ?", (day,))
    profile, confirmed = await profiles.load_profile()
    needs = await get_db().execute("SELECT a.id, a.status, a.job_id, j.company, j.title FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.status IN ('NEEDS YOU','READY FOR REVIEW') ORDER BY a.updated_at DESC LIMIT 8")
    return {"totals": report["totals"], "funnel": report["funnel"], "per_week": report["per_week"], "new_today": new["n"], "last_search": report["searches"][0] if report["searches"] else None, "top_jobs": [jobs.job_out(j) for j in top],
            "needs_you": needs, "tracker": await tracker.overview(), "setup": {"confirmed": bool(confirmed), "checklist": profiles.checklist(profile)}, "prepared_today": await applications.prepared_today(), "daily_limit": (await profiles.load_prefs()).daily_prepare_limit}


@router.get("/analytics")
async def get_analytics():
    return await analytics.report()


# ---- profile ----

async def _profile_out():
    p, confirmed = await profiles.load_profile()
    return {"profile": p.model_dump(), "confirmed_at": confirmed, "checklist": profiles.checklist(p)}


@router.get("/profile")
async def get_profile():
    return await _profile_out()


@router.put("/profile")
async def put_profile(body: Profile):
    await profiles.save_profile(body)
    return await _profile_out()


@router.post("/profile/confirm")
async def confirm_profile():
    await profiles.confirm_profile()
    await jobs.rescore()
    return await _profile_out()


@router.post("/profile/import")
async def import_resume(file: Annotated[UploadFile, File()], track: Annotated[str, Query(min_length=1, max_length=40)] = "Resume"):
    """Returns a merged proposal. Saving it is a separate step, after the user has looked."""
    data = await file.read(MAX_UPLOAD)
    parsed = resume_import.parse(resume_import.extract_text(file.filename or "", data), track.strip())
    current, _ = await profiles.load_profile()
    merged = resume_import.merge(current, Profile.model_validate(parsed["profile"]))
    return {"profile": merged.model_dump(), "warnings": parsed["warnings"]}


# ---- answers ----

class AnswerIn(Model):
    key: str = Field(min_length=1, max_length=260)
    question: str = Field("", max_length=500)
    answer: str = Field(max_length=5000)


@router.get("/answers")
async def get_answers():
    p, _ = await profiles.load_profile()
    return sorted((await answers.bank(p)).values(), key=lambda a: a["key"].startswith("q:"))


@router.put("/answers")
async def put_answer(body: AnswerIn):
    if body.key not in answers.QUESTIONS and not body.key.startswith("q:"):
        body.key = answers.question_key(body.question or body.key)
    from ..services.forms import classify
    if body.key.startswith("q:") and classify(body.question)[1]:
        raise AppError("That's a personal or legal question. Answer it in the form yourself; it isn't stored here.", "LEFT_FOR_YOU", 409)
    if body.answer.strip():
        await answers.save(body.key, body.question, body.answer)
    else:
        await answers.remove(body.key)
    return await get_answers()


# ---- jobs ----

class JobIn(Model):
    source: Literal["manual", "greenhouse", "lever", "ashby", "smartrecruiters"] = "manual"
    company: str = Field(min_length=1, max_length=200)
    company_slug: str = Field("", max_length=200)
    external_id: str = Field("", max_length=200)
    title: str = Field(min_length=2, max_length=300)
    location: str = Field("", max_length=300)
    work_mode: Literal["remote", "hybrid", "office"] | None = None
    posted_at: date | datetime | None = None
    url: Url = ""
    apply_url: Url = ""
    description: str = Field("", max_length=60000)
    salary: str | None = Field(None, max_length=300)


class JobPatch(Model):
    description: str | None = Field(None, max_length=60000)
    shortlisted: bool | None = None


class UrlIn(Model):
    url: Url = Field(min_length=4)


class TextIn(Model):
    text: str = Field(min_length=20, max_length=60000)


@router.get("/jobs")
async def list_jobs(q: str = "", role: str = "", location: str = "", work_mode: Literal["", "remote", "hybrid", "office", "unstated"] = "", max_years: Annotated[float | None, Query(ge=0, le=40)] = None,
                    flag: str = "", source: str = "", min_score: float = 0, show_old: bool = False, shortlisted: bool = False, sort: Literal["score", "posted", "found", "company"] = "score", limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    where, args = ["j.score >= ?"], [min_score]
    def like(text: str) -> str:
        return "%" + text.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"

    for text, columns in ((q, ("title", "company", "location")), (role, ("title",)), (location, ("location",))):
        if text.strip():
            where.append("(" + " OR ".join(f"j.{c} LIKE ? ESCAPE '\\'" for c in columns) + ")")
            args += [like(text)] * len(columns)
    if work_mode:
        where.append("j.work_mode IS NULL" if work_mode == "unstated" else "j.work_mode = ?")
        args += [] if work_mode == "unstated" else [work_mode]
    if max_years is not None:  # jobs that don't state a range stay in, since they may fit
        where.append("COALESCE(json_extract(j.breakdown, '$.parts.experience.min_years'), 0) <= ?")
        args.append(max_years)
    if flag:
        where.append("instr(j.flags, ?) > 0")
        args.append(f'"{flag}"')
    elif not show_old:
        where.append("instr(j.flags, '\"OLD\"') = 0")
    if source:
        where.append("j.source = ?")
        args.append(source)
    if shortlisted:
        where.append("j.shortlisted = 1")
    order = {"score": "j.score DESC, j.posted_at DESC", "posted": "j.posted_at DESC", "found": "j.first_seen_at DESC, j.id DESC", "company": "j.company, j.title"}[sort]
    base = f"FROM jobs j LEFT JOIN applications a ON a.job_id=j.id WHERE {' AND '.join(where)}"
    rows, count = await get_db().many([(f"SELECT {jobs.LIST_COLUMNS}, a.id AS application_id, a.status AS application_status {base} ORDER BY {order} LIMIT ? OFFSET ?", [*args, limit, offset]), (f"SELECT COUNT(*) AS n {base}", args)])
    ranked = await get_setting("ranked_list", [])
    return {"total": count[0]["n"], "jobs": [{**jobs.job_out(r), "number": ranked.index(r["id"]) + 1 if r["id"] in ranked else None} for r in rows]}


@router.get("/jobs/ranked")
async def ranked_jobs():
    ids = await get_setting("ranked_list", [])
    if not ids:
        return []
    rows = {r["id"]: r for r in await get_db().execute(f"SELECT {jobs.LIST_COLUMNS}, a.id AS application_id, a.status AS application_status FROM jobs j LEFT JOIN applications a ON a.job_id=j.id WHERE j.id IN ({','.join('?' * len(ids))})", ids)}
    return [{**jobs.job_out(rows[i]), "number": n} for n, i in enumerate(ids, 1) if i in rows]


@router.post("/jobs/read-url")
async def read_url(body: UrlIn):
    return await manual.from_url(body.url)


@router.post("/jobs/read-text")
async def read_text(body: TextIn):
    return manual.from_text(body.text)


@router.post("/jobs/read-image")
async def read_image(file: Annotated[UploadFile, File()]):
    return await manual.from_image(await file.read(MAX_UPLOAD + 1))


@router.post("/jobs", status_code=201)
async def add_job(body: JobIn):
    data = body.model_dump()
    posted = data.pop("posted_at")
    if posted:
        when = posted if isinstance(posted, datetime) else datetime(posted.year, posted.month, posted.day)
        when = when if when.tzinfo else when.replace(tzinfo=timezone.utc)
        if when > datetime.now(timezone.utc):
            raise AppError("The posting date is in the future")
        posted = when.astimezone(timezone.utc).isoformat(timespec="seconds")
    if any(b in data["apply_url"] for b in ("linkedin.com", "naukri.com")):
        data["apply_url"] = ""
    p, _ = await profiles.load_profile()
    saved = await jobs.save_postings([Posting(**data, posted_at=posted, remote=data["work_mode"] == "remote")], p, await profiles.load_prefs(), None)
    return {**await jobs.get_job(saved["ids"][0]), "already_known": not saved["new"]}


@router.get("/jobs/{job_id}")
async def get_job(job_id: int):
    job = await jobs.get_job(job_id)
    p, _ = await profiles.load_profile()
    wanted = wanted_skills(job["description"])
    best = view_for(p, job).track if p.tracks else ""
    return {**job, "tracks": [{"name": t.name, "fit": round(track_fit(t, wanted, job["title"]), 1), "best": t.name == best} for t in p.tracks], "resumes": await resumes.list_resumes(job_id)}


@router.patch("/jobs/{job_id}")
async def patch_job(job_id: int, body: JobPatch):
    job = await jobs.get_job(job_id)
    if body.description is not None:
        await get_db().execute("UPDATE jobs SET description=? WHERE id=?", (body.description.strip(), job_id))
        await jobs.rescore([job_id])
    if body.shortlisted is not None:
        if body.shortlisted:
            await tracker.ensure(job_id, "SHORTLISTED")
        app = await tracker.for_job(job_id)
        if app and app["status"] in ("DISCOVERED", "SHORTLISTED"):
            await tracker.set_status(app["id"], "SHORTLISTED" if body.shortlisted else "DISCOVERED")
        await get_db().execute("UPDATE jobs SET shortlisted=? WHERE id=?", (body.shortlisted, job_id))
    return await get_job(job["id"])


@router.get("/searches")
async def searches():
    return [{**r, "summary": json.loads(r["summary"])} for r in await get_db().execute("SELECT * FROM searches ORDER BY id DESC LIMIT 30")]


# ---- companies ----

class CompanyIn(Model):
    name: str = Field(min_length=1, max_length=120)
    provider: Literal["greenhouse", "lever", "ashby", "smartrecruiters"]
    slug: str = Field(pattern=r"^[A-Za-z0-9._-]{1,120}$")


@router.get("/companies")
async def companies():
    return [{**c, "enabled": bool(c["enabled"])} for c in await get_db().execute("SELECT * FROM companies ORDER BY name")]


@router.post("/companies", status_code=201)
async def add_company(body: CompanyIn):
    """Checked against the real address before it's saved."""
    from ..providers import ProviderError, http_client
    async with http_client() as http:
        try:
            found = await PROVIDERS[body.provider](http).list_jobs(body.name, body.slug)
        except ProviderError as exc:
            raise AppError(f"Not added. {exc}", "FETCH_FAILED", 422) from exc
    res = await get_db().execute("INSERT INTO companies(name,provider,slug) VALUES (?,?,?) ON CONFLICT(provider,slug) DO NOTHING", (body.name, body.provider, body.slug))
    if not res.affected:
        raise AppError("That company is already on the list", "DUPLICATE", 409)
    return {"jobs_listed": len(found)}


class EnabledIn(Model):
    enabled: bool


@router.patch("/companies/{company_id}")
async def toggle_company(company_id: int, body: EnabledIn):
    res = await get_db().execute("UPDATE companies SET enabled=? WHERE id=?", (body.enabled, company_id))
    if not res.affected:
        raise NotFound("Company")
    return {"ok": True}


# ---- resumes ----

class TrackIn(Model):
    track: str | None = None


@router.get("/resumes")
async def all_resumes(job_id: int | None = None):
    return await resumes.list_resumes(job_id)


@router.post("/jobs/{job_id}/resume", status_code=201)
async def make_resume(job_id: int, body: TrackIn):
    return await resumes.generate(job_id, body.track)


@router.get("/resumes/{resume_id}")
async def one_resume(resume_id: int):
    return await resumes.get_resume(resume_id)


class Bullet(Model):
    text: str = Field(max_length=1500)
    weight: float = 0


class Entry(Model):
    left: str = Field(max_length=300)
    right: str = Field("", max_length=100)
    sub: str = Field("", max_length=600)
    bullets: list[Bullet] = []


class Row(Model):
    category: str = Field(max_length=100)
    items: list[str] = []


class Section(Model):
    key: str = Field(max_length=40)
    heading: str = Field(max_length=100)
    text: str | None = Field(None, max_length=3000)
    rows: list[Row] | None = None
    entries: list[Entry] | None = None
    lines: list[str] | None = None


class ResumeContent(Model):
    track: str = ""
    name: str = Field(max_length=200)
    titles: list[str] = Field(max_length=3)
    tools: list[str] = Field(max_length=12)
    contact: list[str] = Field(max_length=10)
    sections: list[Section] = Field(max_length=15)


@router.put("/resumes/{resume_id}", status_code=201)
async def edit_resume(resume_id: int, body: ResumeContent):
    return await resumes.save_edit(resume_id, body.model_dump(exclude_none=True))


@router.get("/resumes/{resume_id}/preview")
async def resume_preview(resume_id: int):
    """The PDF as a picture. Phone browsers can't show a PDF inside a page."""
    _, body = await resumes.get_file(resume_id, "pdf")
    return Response(await asyncio.to_thread(pdf_picture, body), media_type="image/png")


@router.get("/resumes/{resume_id}/file/{kind}")
async def resume_file(resume_id: int, kind: Literal["pdf", "docx"]):
    name, body = await resumes.get_file(resume_id, kind)
    media = "application/pdf" if kind == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return Response(body, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}"', "X-Content-Type-Options": "nosniff"})


# ---- applications ----

class PrepareIn(Model):
    job_ids: list[int] = Field(min_length=1, max_length=10)
    track: str | None = None


class AnswerEdit(Model):
    index: int
    value: str = Field(max_length=5000)
    remember: bool = False


class AppPatch(Model):
    status: str | None = None
    recruiter: str | None = Field(None, max_length=200)
    notes: str | None = Field(None, max_length=5000)
    follow_up_at: date | None = None
    follow_up_done: bool | None = None
    resume_id: int | None = None


class SubmitIn(Model):
    review_token: str = Field(min_length=64, max_length=64)
    confirm: Literal["SUBMIT"]


class MarkIn(Model):
    applied_on: date | None = None


class ResolveIn(Model):
    submitted: bool


@router.get("/applications")
async def list_applications():
    return [tracker.app_out(r) for r in await get_db().execute(f"{tracker.SELECT} WHERE a.status != 'DISCOVERED' ORDER BY a.updated_at DESC")]


@router.get("/tracker/overview")
async def overview():
    return await tracker.overview()


@router.post("/applications/prepare", status_code=202)
async def prepare(body: PrepareIn):
    return {"task_id": await commands.start_prepare(body.job_ids, body.track)}


@router.get("/applications/{app_id}")
async def one_application(app_id: int):
    app = await tracker.get_application(app_id)
    events = await get_db().execute("SELECT at, from_status, to_status, note FROM application_events WHERE application_id=? ORDER BY id DESC", (app_id,))
    return {**app, "events": events, "moves": sorted(tracker.MOVES[app["status"]], key=tracker.STATUSES.index)}


@router.patch("/applications/{app_id}")
async def patch_application(app_id: int, body: AppPatch):
    app = await tracker.get_application(app_id)
    if body.status:
        await tracker.set_status(app_id, body.status, "Changed by you")
    if body.resume_id is not None:
        r = await resumes.get_resume(body.resume_id)
        if r["job_id"] != app["job_id"]:
            raise AppError("That resume was made for a different job")
        if app["status"] in tracker.AFTER:
            raise AppError("This application has been submitted, so its resume can't change", "ALREADY_SUBMITTED", 409)
        await get_db().execute("UPDATE applications SET resume_id=?, review=NULL, review_token=NULL, review_shown_at=NULL WHERE id=?", (body.resume_id, app_id))
        await applications.worker.close(app_id)
        if app["status"] == "READY FOR REVIEW":
            await tracker.set_status(app_id, "PREPARED", "Resume changed, so the form must be filled again")
    for field in ("recruiter", "notes", "follow_up_at", "follow_up_done"):
        value = getattr(body, field)
        if value is not None:
            await get_db().execute(f"UPDATE applications SET {field}=?, updated_at=? WHERE id=?", (value.isoformat() if isinstance(value, date) else value, now_iso(), app_id))
    return await one_application(app_id)


@router.put("/applications/{app_id}/answers")
async def edit_answers(app_id: int, body: Annotated[list[AnswerEdit], Field(max_length=100)]):
    return await applications.update_answers(app_id, [e.model_dump() for e in body])


@router.post("/applications/{app_id}/fill", status_code=202)
async def fill(app_id: int):
    return {"task_id": await commands.start_fill(app_id)}


@router.get("/applications/{app_id}/review")
async def review(app_id: int):
    return await applications.review(app_id)


@router.post("/applications/{app_id}/submit", status_code=202)
async def submit(app_id: int, body: SubmitIn):
    return {"task_id": await commands.start_submit([(app_id, body.review_token)])}


@router.post("/applications/{app_id}/resolve")
async def resolve(app_id: int, body: ResolveIn):
    return await applications.resolve_unclear(app_id, body.submitted)


@router.post("/applications/{app_id}/mark-submitted")
async def mark_submitted(app_id: int, body: MarkIn):
    done = await tracker.mark_submitted(app_id, "user", "", body.applied_on)
    await applications.worker.close(app_id)
    return done


@router.get("/applications/{app_id}/paste-pack")
async def paste_pack(app_id: int):
    return await applications.paste_pack(app_id)


# ---- drafts and Gmail ----

class DraftIn(Model):
    recipient: str = Field("", max_length=300)
    subject: str = Field(max_length=300)
    body: str = Field(max_length=5000)


async def _draft(draft_id: int) -> dict:
    row = await get_db().one("SELECT * FROM drafts WHERE id=?", (draft_id,))
    if not row:
        raise NotFound("Draft")
    return row


@router.get("/drafts")
async def drafts():
    return await get_db().execute("SELECT d.*, j.company, j.title FROM drafts d LEFT JOIN applications a ON a.id=d.application_id LEFT JOIN jobs j ON j.id=a.job_id ORDER BY d.id DESC LIMIT 50")


@router.post("/applications/{app_id}/follow-up-draft", status_code=201)
async def follow_up_draft(app_id: int):
    app = await tracker.get_application(app_id)
    if not app["applied_at"]:
        raise AppError("Nothing to follow up; this hasn't been submitted", "NOT_SUBMITTED", 409)
    p, _ = await profiles.load_profile()
    subject, body = tracker.follow_up_text(app, p.personal.name)
    res = await get_db().execute("INSERT INTO drafts(application_id,kind,subject,body,created_at) VALUES (?,?,?,?,?)", (app_id, "follow-up", subject, body, now_iso()))
    return await _draft(res.last_id)


@router.put("/drafts/{draft_id}")
async def edit_draft(draft_id: int, body: DraftIn):
    await _draft(draft_id)
    await get_db().execute("UPDATE drafts SET recipient=?, subject=?, body=? WHERE id=?", (body.recipient, body.subject, body.body, draft_id))
    return await _draft(draft_id)


@router.post("/drafts/{draft_id}/to-gmail")
async def draft_to_gmail(draft_id: int):
    d = await _draft(draft_id)
    if d["gmail_draft_id"]:
        raise AppError("This draft is already in Gmail. Edit it there.", "DUPLICATE", 409)
    if "[NEEDS YOU" in d["body"]:
        raise AppError("Replace the [NEEDS YOU] parts first")
    gid = await gmail.create_draft(d)
    await get_db().execute("UPDATE drafts SET gmail_draft_id=? WHERE id=?", (gid, draft_id))
    await audit("gmail.draft_created", "draft", draft_id)
    return await _draft(draft_id)


@router.get("/gmail/status")
async def gmail_status():
    return await gmail.status()


@router.post("/gmail/connect")
async def gmail_connect(drafts: bool = False):
    return {"url": await gmail.auth_url(drafts)}


@router.get("/gmail/callback")
async def gmail_callback(state: str = "", code: str = "", error: str = ""):
    result = "connected"
    try:
        if error or not code:
            raise AppError("Cancelled")
        await gmail.finish(code, state)
    except AppError as exc:
        result = exc.code
    return RedirectResponse(f"{get_settings().frontend_origin}/app/integrations?gmail={result}", 303)


@router.post("/gmail/disconnect")
async def gmail_disconnect():
    await gmail.disconnect()
    return await gmail.status()


@router.get("/gmail/emails")
async def gmail_emails():
    return await get_db().execute("SELECT id, kind, sender, subject, snippet, received_at, jobs_found FROM emails ORDER BY received_at DESC LIMIT 60")


@router.post("/gmail/recruiters")
async def recruiters():
    return await gmail.find_recruiters()


@router.post("/gmail/emails/{email_id}/draft", status_code=201)
async def reply_draft(email_id: str):
    mail = await get_db().one("SELECT * FROM emails WHERE id=? AND kind='recruiter'", (email_id,))
    if not mail:
        raise NotFound("Email")
    p, _ = await profiles.load_profile()
    subject = mail["subject"] if mail["subject"].lower().startswith("re:") else "Re: " + mail["subject"]
    res = await get_db().execute("INSERT INTO drafts(email_id,kind,recipient,subject,body,created_at) VALUES (?,?,?,?,?,?)", (email_id, "recruiter-reply", mail["sender"], subject, gmail.recruiter_reply(p, mail), now_iso()))
    return await _draft(res.last_id)


# ---- commands, tasks, settings ----

class CommandIn(Model):
    text: str = Field(min_length=1, max_length=100)


@router.post("/commands")
async def command(body: CommandIn):
    return await commands.execute(body.text)


@router.get("/tasks")
async def list_tasks():
    return [task_out(t) for t in await get_db().execute("SELECT * FROM tasks ORDER BY id DESC LIMIT 15")]


@router.get("/tasks/{task_id}")
async def one_task(task_id: int):
    row = await get_db().one("SELECT * FROM tasks WHERE id=?", (task_id,))
    if not row:
        raise NotFound("Task")
    return task_out(row)


@router.post("/stop")
async def stop():
    return {"stopped": await tasks.stop_all()}


@router.get("/settings/scoring")
async def get_scoring():
    return (await profiles.load_prefs()).model_dump()


@router.put("/settings/scoring")
async def put_scoring(body: ScoringPrefs):
    if body.total <= 0:
        raise AppError("At least one weight must be above zero")
    await set_setting("scoring", body.model_dump())
    await audit("settings.scoring", "settings")
    return {**body.model_dump(), "rescored": await jobs.rescore()}


@router.get("/settings/automation")
async def get_automation():
    s = get_settings()
    return {**(await profiles.load_automation()).model_dump(), "browser": s.browser_channel, "headless": s.browser_headless}


@router.put("/settings/automation")
async def put_automation(body: AutomationPrefs):
    await set_setting("automation", body.model_dump())
    await audit("settings.automation", "settings", "", body.model_dump())
    return await get_automation()


@router.get("/daily")
async def daily_status():
    return await daily.status()


@router.post("/daily/start", status_code=202)
async def daily_start():
    await profiles.require_confirmed()
    return {"task_id": await daily.start()}


@router.get("/export/{name}")
async def export_file(name: Literal["tracker.xlsx", "master_profile.md", "answer_bank.md"]):
    data, kind = await exports.file(name)
    return Response(data, media_type=kind, headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ---- phone ----

def _port(request: Request) -> int:
    return (request.scope.get("server") or ("", 8000))[1] or 8000


@router.get("/phone")
async def phone_status(request: Request):
    return await phone.status(_port(request))


@router.post("/phone", status_code=201)
async def pair_phone(request: Request):
    return await phone.pair(_port(request))


@router.delete("/phone")
async def unpair_phone(request: Request):
    await phone.unpair()
    return await phone.status(_port(request))


@router.get("/settings/database")
async def database_status():
    """Connection details that are safe to show. The token never leaves the server."""
    db, started = get_db(), perf_counter()
    await db.execute("SELECT 1")
    latency = round((perf_counter() - started) * 1000)
    tables = ("jobs", "companies", "applications", "resumes", "answers", "emails")
    rows = await db.many([("SELECT name, applied_at FROM schema_migrations ORDER BY name", ()), *[(f"SELECT COUNT(*) AS n FROM {t}", ()) for t in tables]])
    return {"host": "Your own database" if get_settings().multi_user else urlsplit(get_settings().turso_database_url).hostname, "latency_ms": latency, "migrations": list(rows[0]), "counts": {t: r[0]["n"] for t, r in zip(tables, rows[1:])}}


@router.get("/audit")
async def audit_log(limit: Annotated[int, Query(ge=1, le=200)] = 50):
    return [{**r, "detail": json.loads(r["detail"])} for r in await get_db().execute("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", (limit,))]
