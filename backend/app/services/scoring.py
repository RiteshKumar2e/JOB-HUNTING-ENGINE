"""Score a job out of 100 and explain every point."""
from __future__ import annotations

from datetime import datetime, timezone

from ..schemas import Profile, ScoringPrefs
from .matching import INDIA, city_matches
from .text import find_skills, parse_experience, parse_salary, scam_signals, split_requirements


def profile_text(p: Profile) -> str:
    """Everything that counts as proof of a skill. Target roles and wishes are left out on purpose."""
    lines = []
    for t in p.tracks:
        lines += [t.summary, *(f"{g.category}: {', '.join(g.items)}" for g in t.skills)]
        for e in t.experience:
            lines += [e.title, *e.bullets]
        for x in t.projects:
            lines += [x.name, ", ".join(x.tech), *x.bullets]
    lines += [c.name for c in p.certifications] + list(p.publications) + [e.degree for e in p.education]
    return "\n".join(lines)


def age_days(posted_at: str | None, now: datetime | None = None) -> float | None:
    if not posted_at:
        return None
    return max(0.0, ((now or datetime.now(timezone.utc)) - datetime.fromisoformat(posted_at)).total_seconds() / 86400)


def _years(y: float) -> str:
    return f"{y:g} year" + ("" if y == 1 else "s")


def _mine(years: float) -> str:
    months = round(years * 12)
    return f"{months} month" + ("" if months == 1 else "s") if 0 < months < 12 else _years(round(years, 1))


def score_skills(p: Profile, description: str) -> dict:
    must_text, nice_text = split_requirements(description)
    have = find_skills(profile_text(p))
    must = list(find_skills(must_text))
    nice = [s for s in find_skills(nice_text) if s not in must]
    m_hit, n_hit = [s for s in must if s in have], [s for s in nice if s in have]
    out = {"matched": m_hit, "missing": [s for s in must if s not in have], "nice_matched": n_hit, "nice_missing": [s for s in nice if s not in have]}
    if not must and not nice:
        return {**out, "ratio": 0.25, "why": "No recognisable skills in the description. Read it yourself before deciding."}
    if must:
        ratio = len(m_hit) / len(must)
        if nice:
            ratio = 0.85 * ratio + 0.15 * len(n_hit) / len(nice)
    else:
        ratio = 0.6 * len(n_hit) / len(nice)
    return {**out, "ratio": ratio, "why": f"Your profile proves {len(m_hit)} of {len(must)} required skills" + (f" and {len(n_hit)} of {len(nice)} optional ones" if nice else "")}


def score_experience(p: Profile, title: str, description: str) -> dict:
    req = parse_experience(title, description)
    low, high, basis = req["min"], req["max"], req["basis"]
    req = {"min_years": low, "max_years": high, "basis": basis}  # "max" means points in a stored part
    if low is None:
        return {**req, "ratio": 0.5, "why": "The posting doesn't state an experience range, so half the points"}
    want = f"{_years(low)} or more" if high is None else f"{low:g} to {_years(high)}"
    if p.total_experience_months is None:
        return {**req, "ratio": 0.5, "why": f"Asks for {want} ({basis}). Your total experience isn't in the profile", "needs_you": True}
    mine = p.total_experience_months / 12
    gap = low - mine
    if gap > 0:
        ratio = 0.5 if gap <= 1 else 0.2 if gap <= 2 else 0.0
        why = f"Asks for {want}; you have {_mine(mine)}. Short by {_mine(gap)}"
    elif high is not None and mine > high + 0.5:
        ratio, why = max(0.3, 1 - 0.25 * (mine - high)), f"Asks for {want}; you have {_mine(mine)}, which is above the range"
    else:
        ratio, why = 1.0, f"Asks for {want}; you have {_mine(mine)}"
    return {**req, "ratio": ratio, "why": f"{why} ({basis})"}


def score_location(p: Profile, location: str, work_mode: str | None) -> dict:
    prefs = p.preferences
    city = next((c for c in prefs.cities if city_matches(location, c)), None)
    wants_remote = "remote" in prefs.work_modes
    if work_mode == "remote" and (wants_remote or not prefs.work_modes):
        return {"ratio": 1.0, "why": "Remote, which you accept"}
    mode_ok = work_mode is None or not prefs.work_modes or work_mode in prefs.work_modes
    note = "" if work_mode else ". Work mode isn't stated"
    if city:
        return {"ratio": 1.0 if mode_ok else 0.6, "why": f"{city} is on your list{note}" if mode_ok else f"{city} is on your list, but it's {work_mode}"}
    if p.relocation.willing:
        listed = [c for c in p.relocation.cities if city_matches(location, c)]
        if listed or (not p.relocation.cities and INDIA.search(location)):
            return {"ratio": 0.7 if mode_ok else 0.4, "why": f"You'd relocate to {location}"}
    return {"ratio": 0.0, "why": f"{location or 'Location not stated'}: not one of your cities"}


def score_freshness(posted_at: str | None, now: datetime | None = None) -> dict:
    age = age_days(posted_at, now)
    if age is None:
        return {"ratio": 0.0, "age_days": None, "why": "The posting date isn't known"}
    ratio = 1.0 if age < 3 else 0.8 if age < 7 else 0.4 if age < 30 else 0.0
    return {"ratio": ratio, "age_days": round(age, 1), "why": "Posted today" if age < 1 else f"Posted {int(age)} day{'s' if int(age) != 1 else ''} ago"}


def score_salary(p: Profile, salary_text: str) -> dict:
    sal = parse_salary(salary_text)
    if not sal:
        return {"ratio": 0.5, "why": "Salary isn't shown, so half the points"}
    shown = f"{sal['min_lpa']:g} to {sal['max_lpa']:g} LPA"
    want, floor = p.compensation.expected_lpa, p.compensation.minimum_lpa
    if want is None and floor is None:
        return {**sal, "ratio": 0.5, "why": f"Shows {shown}. Add your expected CTC to score this"}
    if want is not None and sal["max_lpa"] >= want:
        return {**sal, "ratio": 1.0, "why": f"{shown} reaches your expected {want:g} LPA"}
    if floor is not None and sal["max_lpa"] >= floor:
        return {**sal, "ratio": 0.6, "why": f"{shown} is above your minimum but below what you expect"}
    return {**sal, "ratio": 0.0, "why": f"{shown} is below what you'd accept"}


def score_job(p: Profile, prefs: ScoringPrefs, job: dict, *, applied: bool = False, now: datetime | None = None) -> dict:
    desc = job.get("description") or ""
    parts = {
        "skills": score_skills(p, desc),
        "experience": score_experience(p, job["title"], desc),
        "location": score_location(p, job.get("location") or "", job.get("work_mode")),
        "freshness": score_freshness(job.get("posted_at"), now),
        "salary": score_salary(p, f"{job.get('salary') or ''}\n{desc}"),
    }
    total = prefs.total or 1
    for key, part in parts.items():
        part["max"] = round(getattr(prefs, key) * 100 / total, 1)
        part["points"] = round(part["max"] * part["ratio"], 1)
    flags = []
    age = parts["freshness"]["age_days"]
    if age is not None and age > prefs.max_age_days:
        flags.append("OLD")
    asks = parts["experience"].get("min_years")
    short = asks is not None and p.total_experience_months is not None and 0 < asks - p.total_experience_months / 12 <= 1
    if len(parts["skills"]["missing"]) == 1 or short:
        flags.append("STRETCH")
    scam = scam_signals(desc)
    if scam:
        flags.append("SCAM RISK")
    if applied:
        flags.append("ALREADY APPLIED")
    if job.get("route") == "BY_HAND":
        flags.append("APPLY BY HAND")
    if not desc.strip():
        flags.append("NEEDS YOU")
        parts["skills"]["why"] = "No job description yet. Paste it to get a real score."
    missing = parts["skills"]["missing"]
    return {"score": round(sum(x["points"] for x in parts.values()), 1), "parts": parts, "flags": flags, "scam": scam,
            "why": "; ".join(filter(None, [("Matches " + ", ".join(parts["skills"]["matched"][:5])) if parts["skills"]["matched"] else "", parts["location"]["why"], parts["freshness"]["why"]])),
            "gap": ", ".join(missing[:6]) or ("" if desc.strip() else "Description missing")}
