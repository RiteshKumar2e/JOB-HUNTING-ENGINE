"""Saving, de-duplicating and re-scoring jobs."""
from __future__ import annotations

import json

from ..db import dumps, get_db, now_iso
from ..errors import NotFound
from ..providers import Posting
from ..schemas import Profile, ScoringPrefs
from .matching import dedupe_key
from .profile import load_prefs, load_profile
from .scoring import score_job

APPLIED = {"SUBMITTED", "UNDER REVIEW", "ASSESSMENT", "INTERVIEW", "REJECTED", "OFFER", "WITHDRAWN"}
LIST_COLUMNS = "j.id,j.source,j.company,j.title,j.location,j.work_mode,j.salary,j.posted_at,j.url,j.apply_url,j.route,j.state,j.shortlisted,j.score,j.breakdown,j.flags,j.search_id,j.first_seen_at,j.last_seen_at"


def job_out(row: dict) -> dict:
    return {**row, "breakdown": json.loads(row["breakdown"]), "flags": json.loads(row["flags"]), "shortlisted": bool(row["shortlisted"])}


async def get_job(job_id: int) -> dict:
    row = await get_db().one("SELECT j.*, a.id AS application_id, a.status AS application_status FROM jobs j LEFT JOIN applications a ON a.job_id=j.id WHERE j.id=?", (job_id,))
    if not row:
        raise NotFound("Job")
    return job_out(row)


def merge_postings(postings: list[Posting]) -> list[Posting]:
    """One entry per company and title. Keeps the newest posting and lists every city."""
    best: dict[str, Posting] = {}
    for p in sorted(postings, key=lambda x: (x.source in ("linkedin", "naukri", "manual"), -_epoch(x.posted_at))):
        key = dedupe_key(p.company, p.title)
        if key not in best:
            best[key] = p
        elif p.location and p.location.lower() not in best[key].location.lower():
            best[key].location = "; ".join(filter(None, [best[key].location, p.location]))
    return list(best.values())


def _epoch(iso: str | None) -> float:
    from datetime import datetime
    return datetime.fromisoformat(iso).timestamp() if iso else 0.0


async def save_postings(postings: list[Posting], profile: Profile, prefs: ScoringPrefs, search_id: int | None) -> dict:
    """Returns {'ids': all saved job ids, 'new': how many weren't known before}."""
    postings = merge_postings(postings)
    if not postings:
        return {"ids": [], "new": 0}
    db = get_db()
    rows = await db.execute("SELECT j.id, j.dedupe_key, j.source, j.route, j.description, a.status FROM jobs j LEFT JOIN applications a ON a.job_id=j.id")
    known = {r["dedupe_key"]: r for r in rows}
    statements, now = [], now_iso()
    for p in postings:
        key = dedupe_key(p.company, p.title)
        old = known.get(key)
        route = "FORM" if p.apply_url else "BY_HAND"
        if old and old["route"] == "FORM" and route == "BY_HAND":
            # Already have the direct company link; an alert email adds nothing to it.
            statements.append(("UPDATE jobs SET last_seen_at=? WHERE id=?", (now, old["id"])))
            continue
        if not p.description and old:
            p.description = old["description"]
        s = score_job(profile, prefs, {"title": p.title, "location": p.location, "work_mode": p.work_mode, "description": p.description, "salary": p.salary, "posted_at": p.posted_at, "route": route},
                      applied=bool(old and old["status"] in APPLIED))
        values = (p.source, p.company_slug, p.external_id, p.company, p.title, p.location, p.work_mode, p.description, p.salary, p.posted_at, p.url, p.apply_url or None, route, s["score"], dumps(s), dumps(s["flags"]), search_id, now)
        statements.append(("INSERT INTO jobs(source,company_slug,external_id,company,title,location,work_mode,description,salary,posted_at,url,apply_url,route,score,breakdown,flags,search_id,last_seen_at,first_seen_at,dedupe_key) "
                           "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO UPDATE SET source=excluded.source, company_slug=excluded.company_slug, external_id=excluded.external_id, location=excluded.location, "
                           "work_mode=excluded.work_mode, description=excluded.description, salary=excluded.salary, posted_at=excluded.posted_at, url=excluded.url, apply_url=excluded.apply_url, route=excluded.route, "
                           "score=excluded.score, breakdown=excluded.breakdown, flags=excluded.flags, search_id=excluded.search_id, last_seen_at=excluded.last_seen_at, state='OPEN'", (*values, now, key)))
    for i in range(0, len(statements), 50):
        await db.transaction(statements[i: i + 50])
    keys = [dedupe_key(p.company, p.title) for p in postings]
    ids = {r["dedupe_key"]: r["id"] for r in await db.execute(f"SELECT id, dedupe_key FROM jobs WHERE dedupe_key IN ({','.join('?' * len(keys))})", keys)}
    return {"ids": [ids[k] for k in keys if k in ids], "new": sum(k not in known for k in keys)}


async def rescore(job_ids: list[int] | None = None) -> int:
    """Re-run scoring after the profile, preferences or a description changed."""
    db = get_db()
    profile, _ = await load_profile()
    prefs = await load_prefs()
    where = f"WHERE j.id IN ({','.join('?' * len(job_ids))})" if job_ids else ""
    rows = await db.execute(f"SELECT j.id,j.title,j.location,j.work_mode,j.description,j.salary,j.posted_at,j.route,a.status FROM jobs j LEFT JOIN applications a ON a.job_id=j.id {where}", job_ids or [])
    statements = []
    for r in rows:
        s = score_job(profile, prefs, r, applied=r["status"] in APPLIED)
        statements.append(("UPDATE jobs SET score=?, breakdown=?, flags=? WHERE id=?", (s["score"], dumps(s), dumps(s["flags"]), r["id"])))
    for i in range(0, len(statements), 50):
        await db.transaction(statements[i: i + 50])
    return len(rows)
