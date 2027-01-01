"""PREPARE, FILL, REVIEW and SUBMIT."""
from __future__ import annotations

from ..db import audit, dumps, get_db, now_iso
from ..errors import AppError, NeedsSetup
from ..providers import Greenhouse, ProviderError, http_client
from . import answers, forms, resumes, tracker
from .automation import card_token, worker
from .jobs import get_job
from .profile import load_prefs, require_confirmed
from .tasks import Progress


async def prepared_today() -> int:
    row = await get_db().one("SELECT COUNT(*) AS n FROM applications WHERE prepared_at >= ?", (tracker.today().isoformat(),))
    return row["n"]


async def read_questions(job: dict, progress: Progress | None = None) -> tuple[list[dict], str]:
    """The form's questions and where they came from."""
    if job["route"] == "BY_HAND":
        return forms.standard_fields(), "standard"
    if job["source"] == "greenhouse":
        try:
            async with http_client() as http:
                found = await Greenhouse(http).questions(job["company_slug"], job["external_id"])
            if found:
                return found, "greenhouse"
        except ProviderError as exc:
            if progress:
                await progress(f"Couldn't read the questions from Greenhouse: {exc}", "warning")
    try:
        found = [f for f in await worker.inspect(job["apply_url"]) if f["type"] != "password"]
        if found:
            return found, "form"
    except AppError as exc:
        if exc.code == "JOB_CLOSED":
            raise
        if progress:
            await progress(f"Couldn't read the form in advance: {exc.message}", "warning")
    return forms.standard_fields(), "standard"


async def prepare(job_id: int, progress: Progress | None = None, *, over_limit: bool = False, track: str | None = None) -> dict:
    profile = await require_confirmed()
    job = await get_job(job_id)
    if "SCAM RISK" in job["flags"]:
        raise AppError(f"{job['company']} is marked SCAM RISK. Not preparing it.", "SCAM_RISK", 409)
    if job["application_status"] in tracker.AFTER:
        raise AppError(f"You've already applied to {job['title']} at {job['company']}.", "ALREADY_APPLIED", 409)
    if not job["description"].strip():
        raise NeedsSetup(f"{job['company']}: paste the job description on its page first.", "DESCRIPTION_MISSING")
    limit = (await load_prefs()).daily_prepare_limit
    existing = await tracker.for_job(job_id)
    fresh = not (existing and (existing["prepared_at"] or "") >= tracker.today().isoformat())
    if fresh and not over_limit and await prepared_today() >= limit:
        raise AppError(f"That's {limit} applications prepared today, your daily limit. Change it in Settings if you want more.", "DAILY_LIMIT", 409)
    try:
        questions, source = await read_questions(job, progress)
    except AppError as exc:
        if exc.code == "JOB_CLOSED":
            await close_job(job_id)
        raise
    resume = await resumes.generate(job_id, track)
    bank = await answers.bank(profile, job)
    fields = [forms.answer_field(q, profile, bank) for q in questions]
    app = await tracker.ensure(job_id, "SHORTLISTED")
    await get_db().execute("UPDATE applications SET resume_id=?, fields=?, fields_source=?, review=NULL, review_token=NULL, review_shown_at=NULL, prepared_at=?, updated_at=? WHERE id=?",
                           (resume["id"], dumps(fields), source, now_iso(), now_iso(), app["id"]))
    await worker.close(app["id"])
    if app["status"] == "CLOSED":
        await tracker.set_status(app["id"], "SHORTLISTED", "Reopened")
    await tracker.set_status(app["id"], forms.overall_status(fields), "Resume and answers prepared")
    await audit("application.prepared", "application", app["id"], {"job_id": job_id, "questions": source})
    return await tracker.get_application(app["id"])


async def close_job(job_id: int) -> None:
    await get_db().execute("UPDATE jobs SET state='CLOSED' WHERE id=?", (job_id,))
    app = await tracker.for_job(job_id)
    if app and app["status"] in tracker.BEFORE:
        await tracker.set_status(app["id"], "CLOSED", "The job page is closed")


async def update_answers(app_id: int, edits: list[dict]) -> dict:
    """edits: [{index, value, remember}]. Personal declarations are never stored."""
    app = await tracker.get_application(app_id)
    if app["status"] in tracker.AFTER:
        raise AppError("This application has been submitted, so its answers can't change", "ALREADY_SUBMITTED", 409)
    fields = app["fields"]
    for e in edits:
        if not 0 <= e["index"] < len(fields):
            raise AppError("Unknown field")
        f, value = fields[e["index"]], e["value"].strip()
        if f["status"] == forms.LEFT:
            raise AppError(f"“{f['label']}” is one you answer yourself in the form window. It isn't stored here.", "LEFT_FOR_YOU", 409)
        if f["value"] == "[resume]":
            continue
        if value and f.get("options") and value not in f["options"]:
            raise AppError(f"“{value}” isn't one of the choices for “{f['label']}”")
        f.update(value=value, status=forms.READY if value else forms.NEEDS if f["required"] else forms.OPTIONAL, source="you" if value else "", why="")
        if value and e.get("remember"):
            await answers.save(answers.question_key(f["label"]), f["label"], value)
    await get_db().execute("UPDATE applications SET fields=?, review=NULL, review_token=NULL, review_shown_at=NULL, updated_at=? WHERE id=?", (dumps(fields), now_iso(), app_id))
    await tracker.set_status(app_id, forms.overall_status(fields), "Answers changed")
    return await tracker.get_application(app_id)


async def fill(app_id: int, progress: Progress) -> dict:
    app = await tracker.get_application(app_id)
    if app["status"] in tracker.AFTER:
        raise AppError("You've already applied to this one", "ALREADY_SUBMITTED", 409)
    if app["submit_attempted_at"]:
        raise AppError("SUBMIT was already clicked once and the result wasn't clear. Check your email or the site, then record what happened.", "SUBMIT_UNCLEAR", 409)
    if app["route"] == "BY_HAND":
        raise AppError("This job is applied to by hand. Use its Paste Pack.", "BY_HAND_ONLY", 409)
    if not app["resume_id"]:
        raise NeedsSetup("PREPARE this job first")
    todo = [f["label"] for f in app["fields"] if f["status"] == forms.NEEDS]
    if todo:
        raise NeedsSetup("Answer these first: " + "; ".join(todo[:8]), "NEEDS_YOU", questions=todo)
    job = await get_job(app["job_id"])
    name, pdf = await resumes.get_file(app["resume_id"], "pdf")
    await progress(f"Opening the {job['company']} form")
    try:
        card = await worker.fill(app_id, job, app["fields"], (name, pdf))
    except AppError as exc:
        if exc.code == "JOB_CLOSED":
            await close_job(job["id"])
        raise
    await save_card(app_id, card)
    await tracker.set_status(app_id, "READY FOR REVIEW", "Form filled. Nothing submitted")
    await progress("Filled. Stopped before Submit. Check the review card.")
    return {"application_id": app_id, "job": f"{job['title']} at {job['company']}", "needs_attention": [r["label"] for r in card["rows"] if r["problem"]]}


async def save_card(app_id: int, card: dict) -> dict:
    app = await tracker.get_application(app_id)
    card.setdefault("notes", (app["review"] or {}).get("notes", []))
    token = card_token(app_id, app["resume_id"], card)
    await get_db().execute("UPDATE applications SET review=?, review_token=?, review_shown_at=NULL, updated_at=? WHERE id=?", (dumps(card), token, now_iso(), app_id))
    return card


async def review(app_id: int, *, refresh: bool = True) -> dict:
    """Show the card. Reading it here is what makes SUBMIT possible."""
    app = await tracker.get_application(app_id)
    live = worker.is_open(app_id)
    if app["status"] == "READY FOR REVIEW" and live and refresh:
        await save_card(app_id, await worker.snapshot(app_id))
    if app["review"] or live:
        await get_db().execute("UPDATE applications SET review_shown_at=? WHERE id=? AND review_token IS NOT NULL", (now_iso(), app_id))
    app = await tracker.get_application(app_id)
    blocking = [r["label"] for r in (app["review"] or {}).get("rows", []) if r["required"] and not r["value"]]
    return {**app, "window_open": live, "blocking": blocking, "can_submit": app["status"] == "READY FOR REVIEW" and live and not blocking and not app["submit_attempted_at"] and bool(app["review_token"])}


async def submit(app_id: int, token: str | None, *, via_command: bool = False) -> dict:
    """Click Submit once, and only for the exact card the user has seen."""
    app = await tracker.get_application(app_id)
    label = f"{app['title']} at {app['company']}"
    if app["status"] in tracker.AFTER:
        raise AppError(f"{label} is already submitted", "ALREADY_SUBMITTED", 409)
    if app["submit_attempted_at"]:
        raise AppError("SUBMIT was already clicked once and the result wasn't clear. It won't be clicked again. Record what happened instead.", "SUBMIT_UNCLEAR", 409)
    if app["status"] != "READY FOR REVIEW" or not app["review_token"]:
        raise AppError(f"{label} hasn't been filled and reviewed yet", "NOT_REVIEWED", 409)
    if not app["review_shown_at"]:
        raise AppError(f"Open the review card for {label} first, then SUBMIT", "NOT_REVIEWED", 409)
    if via_command:
        token = app["review_token"]
    if token != app["review_token"]:
        raise AppError("The review card has changed since you opened it. Read it again.", "REVIEW_STALE", 409)
    blank = [r["label"] for r in app["review"]["rows"] if r["required"] and not r["value"]]
    if blank:
        raise AppError("Still empty: " + "; ".join(blank) + ". Fill these in the form window, then refresh the card.", "INCOMPLETE", 409)
    if not worker.is_open(app_id):
        raise AppError("The form window isn't open any more. Run FILL again.", "NO_SESSION", 409)
    await audit("application.submit_approved", "application", app_id, {"token": token, "via": "command" if via_command else "button"})
    # Recorded before the click, and atomically, so a crash or double press can't submit twice.
    claim = await get_db().execute("UPDATE applications SET submit_attempted_at=? WHERE id=? AND submit_attempted_at IS NULL", (now_iso(), app_id))
    if not claim.affected:
        raise AppError("SUBMIT is already in progress", "ALREADY_RUNNING", 409)
    release = lambda: get_db().execute("UPDATE applications SET submit_attempted_at=NULL WHERE id=?", (app_id,))
    try:
        result = await worker.submit(app_id, token, app["resume_id"])
    except AppError:
        await release()  # raised only before any click
        raise
    if result["outcome"] == "CHANGED":
        await release()
        await save_card(app_id, result["card"])
        raise AppError("The form changed after you reviewed it, so nothing was submitted. Read the updated card and approve again.", "REVIEW_STALE", 409)
    if result["outcome"] == "CONFIRMED":
        done = await tracker.mark_submitted(app_id, "engine", result["confirmation"])
        return {"outcome": "CONFIRMED", "confirmation": result["confirmation"], "follow_up_at": done["follow_up_at"], "job": label}
    await audit("application.submit_unclear", "application", app_id, result)
    return {"outcome": "UNCLEAR", "job": label, "message": "Submit was clicked once, but the site showed no clear confirmation. Look at the window and your email, then record what happened. It won't be clicked again."}


async def resolve_unclear(app_id: int, submitted: bool) -> dict:
    app = await tracker.get_application(app_id)
    if not app["submit_attempted_at"] or app["status"] in tracker.AFTER:
        raise AppError("There's nothing to resolve")
    if submitted:
        return await tracker.mark_submitted(app_id, "user", "You confirmed it went through")
    await get_db().execute("UPDATE applications SET submit_attempted_at=NULL, review_token=NULL, review_shown_at=NULL WHERE id=?", (app_id,))
    return await tracker.get_application(app_id)


async def paste_pack(app_id: int) -> dict:
    profile = await require_confirmed()
    app = await tracker.get_application(app_id)
    job = await get_job(app["job_id"])
    bank = await answers.bank(profile, job)
    edited = {f["name"]: f["value"] for f in app["fields"] if f.get("source") == "you"}
    from .resume_builder import claimable_titles
    first = profile.personal.name.split()[0] if profile.personal.name else ""
    skills = [s for s in job["breakdown"].get("parts", {}).get("skills", {}).get("matched", [])][:3]
    note = f"Hi, I've applied for the {job['title']} role at {job['company']}." + (f" I work with {', '.join(skills)}." if skills else "") + f" I'd be glad to share more if it's useful. Thanks, {first}"
    item = lambda label, key: {"label": label, "text": edited.get(key) or bank[key]["answer"], "status": bank[key]["status"]}
    return {"job": {k: job[k] for k in ("id", "title", "company", "url")}, "resume_id": app["resume_id"], "items": [
        {"label": "Headline", "text": " | ".join(claimable_titles(profile, job["title"])[:3]), "status": "READY"}, item("Short intro", "about_50"), item("Current CTC", "current_ctc"), item("Expected CTC", "expected_ctc"), item("Notice period", "notice"),
        item("Why this role", "why_role"), item("Why this company", "why_company"), item("Project", "project"), {"label": "Recruiter note", "text": note, "status": "READY"}]}
