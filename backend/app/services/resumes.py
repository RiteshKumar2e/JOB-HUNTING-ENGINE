from __future__ import annotations

import asyncio
import json
import re

from ..db import audit, dumps, get_db, now_iso
from ..errors import AppError, NotFound
from ..schemas import Profile
from . import resume_builder as rb
from . import resume_render as rr
from .jobs import get_job
from .profile import require_confirmed

META = "id,job_id,version,filename,content,report,created_at"
WEAK = re.compile(r"(?i)^(?:was |were |responsible for|worked on|helped|involved in)")


def _out(row: dict) -> dict:
    return {**row, "content": json.loads(row["content"]), "report": json.loads(row["report"])}


def produce(profile: Profile, job: dict, content: dict, *, auto_fit: bool = True) -> tuple[dict, dict, bytes, bytes]:
    max_pages = 1 if (profile.total_experience_months or 0) < 36 else 2
    dropped: list[str] = []
    if auto_fit:
        content, pdf, size, dropped = rr.fit(content, max_pages)
    else:
        for size in (11, 10.5, 10):
            pdf, pages = rr.render_pdf(content, size)
            if pages <= max_pages:
                break
    truth = rb.verify(content, profile)
    report = rb.keyword_report(content, profile, job.get("description") or "")
    checks = [{"check": "Every line is in the Master Profile", "ok": truth["unsupported"] == 0, "detail": f"{truth['verified']} verified, {truth['check']} to read yourself, {truth['unsupported']} unsupported"}, *rr.check_pdf(pdf, content, max_pages)]
    weak = [rb.plain(b["text"])[:60] for s in content["sections"] for e in s.get("entries") or [] for b in e["bullets"] if WEAK.match(rb.plain(b["text"]))]
    checks.append({"check": "Bullets start with an active verb", "ok": not weak, "detail": "; ".join(weak)})
    matched = [k["keyword"] for k in report["keywords"] if k["status"] in ("GOOD", "ONCE")]
    first = next((e["left"] for s in content["sections"] if s["key"] == "projects" for e in s["entries"][:1]), None)
    changed = [f"Based on your {content['track']} resume" if content.get("track") else "Based on your profile",
               f"Led with the skills this job names: {', '.join(matched[:5])}" if matched else "None of this job's named skills are in your profile",
               f"Put {first} first among the projects" if first else "No projects in the profile",
               f"Left out {len(dropped)} less relevant line(s) to fit" if dropped else "Kept every selected line"]
    return content, {**report, "truth": truth, "checks": checks, "changed": changed, "dropped": dropped, "font_size": size}, pdf, rr.render_docx(content, size)


async def _store(job: dict, profile: Profile, content: dict, report: dict, pdf: bytes, docx: bytes) -> dict:
    db = get_db()
    res = await db.execute("INSERT INTO resumes(job_id,version,filename,content,report,pdf,docx,created_at) SELECT ?, COALESCE(MAX(version),0)+1, ?,?,?,?,?,? FROM resumes WHERE job_id=?",
                           (job["id"], rb.file_stem(profile.personal.name, job["company"], job["title"]), dumps(content), dumps(report), pdf, docx, now_iso(), job["id"]))
    await audit("resume.created", "resume", res.last_id, {"job_id": job["id"]})
    return await get_resume(res.last_id)


async def generate(job_id: int, track: str | None = None) -> dict:
    profile = await require_confirmed()
    job = await get_job(job_id)
    if not (job["description"] or "").strip():
        raise AppError("This job has no description yet. Paste it on the job page first.", "DESCRIPTION_MISSING", 409)
    content, report, pdf, docx = await asyncio.to_thread(lambda: produce(profile, job, rb.build(rb.view_for(profile, job, track), job)))
    return await _store(job, profile, content, report, pdf, docx)


async def save_edit(resume_id: int, content: dict) -> dict:
    """An edit becomes a new version. Facts that aren't in the Master Profile are refused."""
    profile = await require_confirmed()
    old = await get_resume(resume_id)
    job = await get_job(old["job_id"])
    content, report, pdf, docx = await asyncio.to_thread(lambda: produce(profile, job, content, auto_fit=False))
    bad = [x for x in report["truth"]["lines"] if x["status"] == "UNSUPPORTED"]
    if bad:
        raise AppError("Not saved. These lines contain facts that aren't in your Master Profile. Add them there first if they're true.", "UNSUPPORTED_FACTS", 422, lines=bad)
    if not report["checks"][1]["ok"]:
        raise AppError("Not saved. It no longer fits on the allowed number of pages. Shorten something.", "TOO_LONG", 422)
    return await _store(job, profile, content, report, pdf, docx)


async def get_resume(resume_id: int) -> dict:
    row = await get_db().one(f"SELECT {META} FROM resumes WHERE id=?", (resume_id,))
    if not row:
        raise NotFound("Resume")
    return _out(row)


async def list_resumes(job_id: int | None = None) -> list[dict]:
    sql = "SELECT r.id,r.job_id,r.version,r.filename,r.created_at,j.company,j.title FROM resumes r JOIN jobs j ON j.id=r.job_id"
    return await get_db().execute(sql + (" WHERE r.job_id=? ORDER BY r.version DESC" if job_id else " ORDER BY r.created_at DESC"), (job_id,) if job_id else ())


async def get_file(resume_id: int, kind: str) -> tuple[str, bytes]:
    row = await get_db().one(f"SELECT filename, {'pdf' if kind == 'pdf' else 'docx'} AS body FROM resumes WHERE id=?", (resume_id,))
    if not row:
        raise NotFound("Resume")
    return f"{row['filename']}.{'pdf' if kind == 'pdf' else 'docx'}", row["body"]
