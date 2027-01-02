from __future__ import annotations

import json
from collections import Counter
from datetime import date, timedelta

from ..db import get_db
from .tracker import AFTER, today

RESPONDED = {"ASSESSMENT", "INTERVIEW", "OFFER", "REJECTED"}


async def report() -> dict:
    db = get_db()
    jobs, apps, events, searches = await db.many([
        ("SELECT id, source, score, flags, state FROM jobs", ()),
        ("SELECT a.id, a.status, a.applied_at, j.source, j.title, j.score, j.breakdown FROM applications a JOIN jobs j ON j.id=a.job_id", ()),
        ("SELECT application_id, to_status FROM application_events", ()), ("SELECT id, started_at, status, summary FROM searches ORDER BY id DESC LIMIT 20", ())])
    reached: dict[int, set] = {}
    for e in events:
        reached.setdefault(e["application_id"], set()).add(e["to_status"])
    sent = [a for a in apps if a["applied_at"]]
    ever = lambda a, st: st in reached.get(a["id"], set()) or a["status"] == st
    replied = [a for a in sent if any(ever(a, s) for s in RESPONDED)]
    rate = lambda part, whole: round(100 * len(part) / len(whole), 1) if whole else None
    t = today()
    monday = t - timedelta(days=t.weekday())
    weeks = [monday - timedelta(weeks=i) for i in range(7, -1, -1)]
    per_week = [{"week": w.isoformat(), "applications": sum(w <= date.fromisoformat(a["applied_at"]) < w + timedelta(weeks=1) for a in sent)} for w in weeks]
    bands = [(80, 101, "80 to 100"), (60, 80, "60 to 79"), (40, 60, "40 to 59"), (0, 40, "Below 40")]
    by = lambda rows, key: [{"name": k, "sent": n, "replies": sum(a[key] == k for a in replied)} for k, n in Counter(a[key] for a in rows).most_common()]
    missing = Counter(s for a in sent for s in json.loads(a["breakdown"]).get("parts", {}).get("skills", {}).get("missing", []))
    return {
        "totals": {"jobs": len(jobs), "high_match": sum((j["score"] or 0) >= 70 and j["state"] == "OPEN" and not any(f in j["flags"] for f in ('"OLD"', "SCAM RISK", "ALREADY APPLIED")) for j in jobs),
                   "prepared": sum(a["status"] in ("PREPARED", "NEEDS YOU", "READY FOR REVIEW") for a in apps), "submitted": len(sent), "interviews": sum(ever(a, "INTERVIEW") for a in sent), "offers": sum(ever(a, "OFFER") for a in sent),
                   "rejected": sum(a["status"] == "REJECTED" for a in sent), "reply_rate": rate(replied, sent), "interview_rate": rate([a for a in sent if ever(a, "INTERVIEW")], sent)},
        "funnel": [{"stage": "Found", "count": len(jobs)}, {"stage": "Prepared", "count": sum(bool(a["applied_at"]) or ever(a, "PREPARED") or ever(a, "NEEDS YOU") for a in apps)}, {"stage": "Submitted", "count": len(sent)},
                   {"stage": "Interview", "count": sum(ever(a, "INTERVIEW") for a in sent)}, {"stage": "Offer", "count": sum(ever(a, "OFFER") for a in sent)}],
        "per_week": per_week, "score_bands": [{"band": n, "count": sum(lo <= (j["score"] or 0) < hi for j in jobs)} for lo, hi, n in bands],
        "jobs_by_source": [{"name": k, "count": n} for k, n in Counter(j["source"] for j in jobs).most_common()], "sent_by_source": by(sent, "source"),
        "missing_skills": [{"skill": s, "count": n} for s, n in missing.most_common(8)], "honest_report": honest_report(sent, replied, missing),
        "searches": [{**s, "summary": json.loads(s["summary"])} for s in searches],
    }


def honest_report(sent: list, replied: list, missing: Counter) -> dict:
    if len(sent) < 15:
        return {"ready": False, "message": f"{len(sent)} of 15 applications sent. The report starts at 15, because fewer than that says very little."}
    titles = Counter(a["title"] for a in replied)
    top = missing.most_common(1)
    if not replied:
        change = "No replies yet. Apply only to jobs scoring 70 or more, and ask for a referral before applying."
    elif top and top[0][1] >= len(sent) / 3:
        change = f"Learn or show evidence of {top[0][0]}, or skip jobs that require it."
    else:
        change = f"Apply to more jobs like {titles.most_common(1)[0][0]}; that's where the replies came from."
    return {"ready": True, "sent": len(sent), "replies": len(replied), "answered": [t for t, _ in titles.most_common(3)], "most_missing": top[0][0] if top else None, "change": change}
