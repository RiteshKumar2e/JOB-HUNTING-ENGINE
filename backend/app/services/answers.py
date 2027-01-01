"""The Answer Bank. Every generated sentence is assembled from Master Profile facts."""
from __future__ import annotations

import re

from ..db import audit, get_db, now_iso
from ..schemas import Profile, ProfileView
from .resume_builder import date_key, relevance, view_for, wanted_skills
from .resume_builder import short_date
from .scoring import profile_text
from .text import find_skills, norm, skill_wording

NEEDS = "NEEDS YOU"
READY = "READY"
PAST = {"Built", "Led", "Won", "Wrote", "Ran", "Made", "Cut", "Taught", "Drove", "Set", "Shipped", "Grew"}

QUESTIONS = {
    "about_50": "Tell us about yourself (50 words)", "about_120": "Tell us about yourself (120 words)", "why_role": "Why this role?", "why_company": "Why this company?",
    "why_leaving": "Why are you leaving?", "project": "Describe a project you're proud of", "technical": "Describe your technical experience",
    "current_ctc": "Current CTC", "expected_ctc": "Expected CTC", "notice": "Notice period", "joining": "Earliest joining date", "relocation": "Are you willing to relocate?",
    "work_auth": "Work authorisation", "heard": "How did you hear about us?",
}


def first_person(bullet: str) -> str:
    """'Built X. Scored Y.' -> 'I built X. I scored Y.'"""
    out = []
    for s in re.split(r"(?<=[.!?;])\s+(?=[A-Za-z])", bullet.replace("**", "").strip()):
        word = s.split()[0] if s.split() else ""
        if word[:1].isupper() and (word in PAST or re.fullmatch(r"[A-Z][a-z]+ed", word)):
            s = "I " + s[0].lower() + s[1:]
        out.append(s)
    text = " ".join(out)
    return text if text.endswith((".", "!", "?")) else text + "."


def words(text: str) -> int:
    return len(text.split())


def limit(sentences: list[str], maximum: int) -> str:
    out: list[str] = []
    for s in sentences:
        if s and words(" ".join([*out, s])) <= maximum:
            out.append(s)
    return " ".join(out)


def _and(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def _intro(p: ProfileView) -> str:
    if not p.education:
        return f"I'm {p.personal.name}."
    e = p.education[0]
    from datetime import date
    done = (0, 0) < date_key(e.end) <= (date.today().year, date.today().month)
    return f"I'm {p.personal.name}, a {e.degree} {'graduate' if done else 'student'} from {e.institution}."


def _now(p: ProfileView) -> str:
    if not p.experience:
        return ""
    x = max(p.experience, key=lambda e: (date_key(e.end), date_key(e.start)))
    current = date_key(x.end)[0] == 9999
    art = "an" if x.title[:1].lower() in "aeiou" else "a"
    return f"I'm currently {art} {x.title} at {x.company}." if current else f"I was {art} {x.title} at {x.company} until {short_date(x.end)}."


def _best_work(p: ProfileView, wanted: dict) -> list[tuple[float, str, str]]:
    """(relevance, where, bullet), most relevant first."""
    items = [(relevance(b, wanted), x.name, b) for x in p.projects for b in x.bullets] + [(relevance(b, wanted), f"{e.title}, {e.company}", b) for e in p.experience for b in e.bullets]
    return sorted(items, key=lambda i: -i[0])


def generate(profile: Profile, job: dict | None = None) -> dict[str, dict]:
    """Answers for one job, or generic ones when there's no job. Unknown facts are marked NEEDS YOU."""
    job = job or {"title": (profile.preferences.target_roles or [""])[0], "description": "", "company": ""}
    p = view_for(profile, job)
    wanted = wanted_skills(job.get("description") or "")
    text = profile_text(profile)
    have = find_skills(text)
    mine = [skill_wording(text, s) for s in sorted(wanted, key=lambda s: -wanted[s]) if s in have][:5] or [i for g in p.skills for i in g.items][:5]
    work = _best_work(p, wanted)
    role, company = job["title"] or "[role]", job.get("company") or "[company]"
    out: dict[str, dict] = {}

    def put(key, answer, status=READY):
        out[key] = {"key": key, "question": QUESTIONS[key], "answer": answer, "status": status if answer else NEEDS, "origin": "generated"}

    uses = f"I work mainly with {_and(mine)}." if mine else ""
    put("about_50", limit([_intro(p), _now(p), uses], 50))
    put("about_120", limit([_intro(p), _now(p), *[first_person(b) for _, _, b in work[:2]], uses], 120))
    if work:
        _, where, bullet = work[0]
        put("why_role", limit([f"The {role} role asks for {_and(mine[:3])}, which I already use." if wanted and mine else f"The {role} role matches the work I already do.",
                               f"The closest example is {where}.", first_person(bullet), "I'd like to keep doing that kind of work with a team that ships it."], 120))
        line = next((s.strip("- ") for s in re.split(r"(?<=[.!?])\s+|\n", job.get("description") or "") if job.get("company") and norm(job["company"]) in norm(s) and 8 <= words(s) <= 32 and not s.rstrip().endswith(":")
                     and not re.search(r"(?i)equal opportunit|apply|recruit|privacy|fraud|fee", s)), None)
        put("why_company", limit([f"Your posting says: “{line.rstrip('.')}.”" if line else "", f"That's close to what I did on {where}." if line else f"The work {company} describes is close to what I did on {where}.", first_person(bullet)], 120))
        best = max(p.projects, key=lambda x: sum(relevance(b, wanted) for b in x.bullets), default=None)
        if best:
            put("project", limit([f"The project I'm proudest of is {best.name}.", *[first_person(b) for b in best.bullets]], 120))
        else:
            put("project", limit([f"At {where}:", *[first_person(b) for _, w, b in work if w == where]], 120))
        put("technical", limit([uses, *[first_person(b) for _, _, b in work[:3]]], 120))
    else:
        for k in ("why_role", "why_company", "project", "technical"):
            put(k, "")
    put("why_leaving", profile.reason_for_leaving)
    c, n, r = profile.compensation, profile.notice, profile.relocation
    put("current_ctc", "Fresher, no current CTC" if c.is_fresher else f"{c.current_lpa:g} LPA" + (f" ({c.current_breakup})" if c.current_breakup else "") if c.current_lpa is not None else "")
    put("expected_ctc", f"{c.expected_lpa:g} LPA" if c.expected_lpa is not None else "")
    put("notice", "" if n.days is None else ("Immediately available" if n.days == 0 else f"{n.days} days" + (", serving now" if n.serving else "") + (", buyout possible" if n.buyout else "")))
    put("joining", n.earliest_joining or ("Immediately" if n.days == 0 else f"{n.days} days from the offer" if n.days is not None else ""))
    put("relocation", "" if r.willing is None else "No" if not r.willing else "Yes" + (f", to {_and(r.cities)}" if r.cities else ""))
    put("work_auth", profile.work_authorization)
    heard = {"linkedin": "LinkedIn job alert", "naukri": "Naukri job alert", "manual": ""}.get(job.get("source", ""), f"{company} careers page" if job.get("company") else "")
    put("heard", heard)
    return out


async def saved() -> dict[str, dict]:
    return {r["key"]: r for r in await get_db().execute("SELECT key, question, answer, origin, updated_at FROM answers")}


async def bank(profile: Profile, job: dict | None = None) -> dict[str, dict]:
    """Generated answers with the user's own wording on top."""
    out = generate(profile, job)
    for key, row in (await saved()).items():
        if row["answer"]:
            out[key] = {**row, "status": READY}
    return out


def question_key(question: str) -> str:
    return "q:" + norm(question)[:200]


async def save(key: str, question: str, answer: str) -> None:
    await get_db().execute("INSERT INTO answers(key,question,answer,origin,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET answer=excluded.answer, origin=excluded.origin, updated_at=excluded.updated_at",
                           (key, QUESTIONS.get(key, question), answer.strip(), "user", now_iso()))
    await audit("answer.saved", "answer", key)


async def remove(key: str) -> None:
    await get_db().execute("DELETE FROM answers WHERE key=?", (key,))
