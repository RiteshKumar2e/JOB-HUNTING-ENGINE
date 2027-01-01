"""Builds a resume for one job by selecting and ordering facts from the Master Profile.

Nothing is written from scratch except the connecting words in the summary, so the truth
check in `verify` can trace every line back to the profile.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime

from ..schemas import Experience, Profile, ProfileView, Project
from .matching import title_matches
from .scoring import profile_text
from .text import find_skills, norm, skill_wording, split_requirements

METRIC = re.compile(r"(?<![\w*.])[~₹$]?\d[\d,]*(?:\.\d+)?\s?(?:%(?:\s?±\s?[\d.]+%?)?|\+|x\b|[MKk](?:\b|-|\+)|ms\b|s\b|(?:images|users|participants|teams|endpoints|parameters|seeds|schemes|percentile|languages)\b)[\w]*")
MONTHS = {m: i for i, m in enumerate(("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), 1)}


def plain(s: str) -> str:
    return s.replace("**", "")


def bold_metrics(text: str) -> str:
    return METRIC.sub(lambda m: f"**{m[0].rstrip()}**" + m[0][len(m[0].rstrip()):], plain(text))


def date_key(value: str) -> tuple[int, int]:
    low = value.lower()
    if "present" in low or "current" in low:
        return (9999, 12)
    year = re.search(r"\b(?:19|20)\d\d\b", low)
    month = next((n for m, n in MONTHS.items() if m in low), 0)
    return (int(year[0]), month) if year else (0, 0)


def short_date(value: str) -> str:
    return re.sub(r"\b(January|February|March|April|June|July|August|September|October|November|December)\b", lambda m: m[0][:3], value)


def span(start: str, end: str) -> str:
    return " – ".join(short_date(x) for x in (start, end) if x) if start != end else short_date(start)


def relevance(text: str, wanted: dict[str, float]) -> float:
    return sum(wanted.get(s, 0) for s in find_skills(text)) + (0.6 if METRIC.search(text) else 0)


def file_stem(name: str, company: str, role: str) -> str:
    clean = lambda s: re.sub(r"_+", "_", re.sub(r"[^A-Za-z0-9]+", "_", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode())).strip("_")
    return "_".join(filter(None, (clean(name), clean(company)[:40], clean(role)[:60], "Resume")))


def wanted_skills(description: str) -> dict[str, float]:
    must, nice = split_requirements(description)
    out = {s: 1.0 for s in find_skills(nice)}
    out.update({s: 2.0 + min(n, 3) * 0.3 for s, n in find_skills(must).items()})
    return out


def same_thing(a: str, b: str) -> bool:
    """Whether two headings name the same job or project in slightly different words."""
    words = lambda s: set(norm(s.replace("&", " and ")).split()) - {"and", "the", "of", "for"}
    x, y = words(a), words(b)
    return bool(x and y) and len(x & y) / len(x | y) >= 0.7


def project_key(name: str) -> str:
    return norm(re.split(r"\s*(?::|\||–|—| - )\s*", name)[0])


def track_fit(track, wanted: dict[str, float], job_title: str) -> float:
    """How well a track speaks to this job: what it proves, plus how much its own headline says so."""
    everything = find_skills("\n".join([track.summary, *(", ".join(g.items) for g in track.skills), *(b for x in [*track.experience, *track.projects] for b in x.bullets)]))
    headline = find_skills(track.summary + "\n" + track.name)
    title = find_skills(job_title)
    words = set(norm(track.summary + " " + track.name).split())
    shared = words & (set(norm(job_title).split()) - {"and", "of", "the", "engineer", "developer", "intern", "senior", "junior"})
    return sum(w for s, w in wanted.items() if s in everything) + sum(w for s, w in wanted.items() if s in headline) + 4 * len(shared) + 4 * sum(s in headline for s in title)


def view_for(p: Profile, job: dict, track_name: str | None = None) -> ProfileView:
    """Pick the track that suits the job, then add jobs, projects and skills only the other tracks have."""
    wanted = wanted_skills(job.get("description") or "")
    if not p.tracks:
        return ProfileView(**p.model_dump())
    main = next((t for t in p.tracks if t.name == track_name), None) or max(p.tracks, key=lambda t: track_fit(t, wanted, job["title"]))
    main = main.model_copy(deep=True)
    for other in (t for t in p.tracks if t.name != main.name):
        main.experience += [e for e in other.experience if not any(same_thing(f"{e.title} {e.company}", f"{m.title} {m.company}") for m in main.experience)]
        main.projects += [x for x in other.projects if project_key(x.name) not in {project_key(m.name) for m in main.projects}]
        have = {i.lower() for g in main.skills for i in g.items}
        for g in other.skills:
            extra = [i for i in g.items if i.lower() not in have and any(s in wanted for s in find_skills(i))]
            home = next((m for m in main.skills if norm(m.category) == norm(g.category)), None)
            if extra and home:
                home.items += extra
            elif extra:
                main.skills.append(g.model_copy(update={"items": extra}))
    data = main.model_dump()
    return ProfileView(**p.model_dump(), track=data.pop("name"), **data)


def claimable_titles(p: Profile, job_title: str) -> list[str]:
    roles = p.preferences.target_roles
    first = title_matches(job_title, roles)
    return ([first] if first else []) + [r for r in roles if r != first]


def build_summary(p: ProfileView, wanted: dict[str, float], job_title: str) -> str:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", p.summary.strip()) if s.strip()]
    if sentences:
        keep = {0, *sorted(range(1, len(sentences)), key=lambda i: -relevance(sentences[i], wanted))[:2]}
        lead = [sentences[i] for i in sorted(keep)]
    else:
        lead = []
        if p.education:
            e = p.education[0]
            done = (0, 0) < date_key(e.end) <= (datetime.now().year, datetime.now().month)
            lead.append(f"{e.degree} {'graduate' if done else 'student'} from {e.institution}.")
        if p.experience:
            x = max(p.experience, key=lambda e: date_key(e.end))
            lead.append(f"{x.title} at {x.company}.")
    text = " ".join(lead)
    have = find_skills(profile_text(p))
    already = find_skills(text)
    extra = [s for s in sorted(wanted, key=lambda s: -wanted[s]) if s in have and s not in already][:5]
    if extra:
        names = [skill_wording(profile_text(p), s) for s in extra]
        text += " Hands-on with " + (", ".join(names[:-1]) + " and " + names[-1] if len(names) > 1 else names[0]) + "."
    # Bold the role, then the tools this job asks for.
    for role in claimable_titles(p, job_title)[:1]:
        text = re.sub(re.escape(role), lambda m: f"**{m[0]}**", text, count=1, flags=re.I)
    for s in sorted(wanted, key=lambda s: -wanted[s])[:10]:
        if s in have:
            word = skill_wording(text, s)
            text = re.sub(rf"(?<![\w*]){re.escape(word)}(?![\w*])", lambda m: f"**{m[0]}**", text, count=1)
    return text


def build(p: ProfileView, job: dict) -> dict:
    wanted = wanted_skills(job.get("description") or "")
    have = find_skills(profile_text(p))
    fresher = (p.total_experience_months or 0) < 12

    groups = []
    for g in p.skills:
        score = lambda item: sum(wanted.get(s, 0) for s in find_skills(item))
        groups.append((sum(map(score, g.items)), {"category": g.category, "items": sorted(g.items, key=lambda i: -score(i))}))
    groups.sort(key=lambda x: -x[0])
    rows = [g for _, g in groups][:8]

    tools = [skill_wording(", ".join(i for g in p.skills for i in g.items), s) for s in sorted(wanted, key=lambda s: -wanted[s]) if s in find_skills(", ".join(i for g in p.skills for i in g.items))]
    for g in rows:
        tools += [i for i in g["items"] if i not in tools]
    tools = list(dict.fromkeys(tools))[:7]

    def bullets(items: list[str], limit: int) -> list[dict]:
        ranked = sorted(range(len(items)), key=lambda i: -relevance(items[i], wanted))[:limit]
        return [{"text": bold_metrics(items[i]), "weight": round(relevance(items[i], wanted), 2)} for i in sorted(ranked)]

    def job_entry(e: Experience) -> dict:
        return {"left": e.title, "right": span(e.start, e.end), "sub": " | ".join(filter(None, (e.company, e.location, f"({e.about})" if e.about else ""))), "bullets": bullets(e.bullets, 5)}

    def project_entry(x: Project) -> dict:
        return {"left": x.name, "right": short_date(x.date), "sub": " | ".join([", ".join(x.tech)] * bool(x.tech) + [re.sub(r"^https?://(www\.)?", "", u).rstrip("/") for u in x.links]), "bullets": bullets(x.bullets, 3)}

    ordered = sorted(p.experience, key=lambda e: (date_key(e.end), date_key(e.start)), reverse=True)
    paid = [e for e in ordered if e.kind == "employment"]
    interns = [e for e in ordered if e.kind != "employment"]
    projects = sorted(p.projects, key=lambda x: -sum(relevance(b, wanted) for b in [*x.bullets, ", ".join(x.tech)]))[:3]

    sections = [{"key": "summary", "heading": "Professional Summary", "text": build_summary(p, wanted, job["title"])},
                {"key": "skills", "heading": "Technical Skills" if have else "Core Skills", "rows": rows}]
    if paid:
        sections.append({"key": "experience", "heading": "Professional Experience", "entries": [job_entry(e) for e in paid]})
    if interns:
        has_research = any(e.kind == "research" for e in interns)
        sections.append({"key": "internship", "heading": "Research and Internship Experience" if has_research else "Internship", "entries": [job_entry(e) for e in interns]})
    if projects:
        sections.append({"key": "projects", "heading": "Projects" if fresher else "Key Projects", "entries": [project_entry(x) for x in projects]})
    if p.certifications:
        sections.append({"key": "certifications", "heading": "Certifications", "lines": [" | ".join(filter(None, (c.name, c.issuer, short_date(c.date)))) for c in p.certifications]})
    if p.publications:
        ranked = sorted(p.publications, key=lambda t: -relevance(t, wanted))
        sections.append({"key": "publications", "heading": "Publications", "lines": ranked[:3]})
    if p.achievements:
        sections.append({"key": "achievements", "heading": "Awards and Achievements", "lines": [bold_metrics(": ".join(filter(None, (a.title, a.detail)))) for a in p.achievements]})
    if p.leadership:
        sections.append({"key": "leadership", "heading": "Leadership", "lines": [" | ".join(filter(None, (", ".join(filter(None, (l.role, l.organisation))), span(l.start, l.end), l.detail))) for l in sorted(p.leadership, key=lambda l: date_key(l.end), reverse=True)]})
    sections.append({"key": "education", "heading": "Education", "entries": [{"left": e.degree, "right": span(e.start, e.end), "sub": " | ".join(filter(None, (e.institution, e.location, e.grade))), "bullets": []} for e in p.education]})

    short = lambda u: re.sub(r"^https?://(www\.)?", "", u).rstrip("/")
    return {"track": p.track, "name": p.personal.name.upper(), "titles": claimable_titles(p, job["title"])[:3], "tools": tools,
            "contact": [x for x in (p.personal.phone, p.personal.email, short(p.links.linkedin), short(p.links.github), short(p.links.portfolio), p.personal.city) if x],
            "sections": [s for s in sections if any(s.get(k) for k in ("text", "rows", "entries", "lines"))]}


def trim_once(content: dict) -> str | None:
    """Remove the least relevant removable item. Returns what was removed, or None when nothing is left to trim."""
    options = []
    for s in content["sections"]:
        lines = s.get("lines") or []
        floor = {"publications": 1, "achievements": 2, "leadership": 1, "certifications": 1}.get(s["key"], 99)
        if len(lines) > floor:
            options.append((0.4 + 0.1 * (len(lines) == floor + 1), s["lines"], len(lines) - 1))
        entries = s.get("entries") or []
        for e in entries:
            if len(e["bullets"]) > 1:
                i = min(range(len(e["bullets"])), key=lambda n: e["bullets"][n]["weight"])
                options.append((e["bullets"][i]["weight"] + (1.5 if len(e["bullets"]) <= 2 else 0), e["bullets"], i))
        if s["key"] == "projects" and len(entries) > 2:
            options.append((min(3.0, sum(b["weight"] for b in entries[-1]["bullets"])), entries, len(entries) - 1))
    if not options:
        for key in ("leadership", "publications", "certifications", "achievements"):
            for i, s in enumerate(content["sections"]):
                if s["key"] == key:
                    return f"section {content['sections'].pop(i)['heading']}"
        return None
    _, where, i = min(options, key=lambda o: o[0])
    gone = where.pop(i)
    return plain(gone if isinstance(gone, str) else gone.get("text") or gone.get("left", ""))[:90]


def content_lines(content: dict) -> list[tuple[str, str]]:
    """(section, text) for every line of fact on the page."""
    out = [("header", content["name"]), *(("title", t) for t in content["titles"]), *(("skills", t) for t in content["tools"]), *(("header", c) for c in content["contact"])]
    for s in content["sections"]:
        if s.get("text"):
            out += [(s["key"], x) for x in re.split(r"(?<=[.!?])\s+", s["text"]) if x]
        out += [("skills", i) for r in s.get("rows") or [] for i in r["items"]]
        out += [(s["key"], x) for x in s.get("lines") or []]
        for e in s.get("entries") or []:
            out += [(s["key"], x) for x in (e["left"], e["right"], *e["sub"].split(" | ")) if x] + [(s["key"], b["text"]) for b in e["bullets"]]
    return [(k, plain(t)) for k, t in out]


NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
CONNECTING = set(norm("hands on with and graduate student from at in of for the a an to by using on as").split())


def verify(content: dict, p: Profile) -> dict:
    """Independent truth check: does each line exist in the Master Profile?"""
    facts: list[str] = []

    def walk(v):
        if isinstance(v, dict):
            for x in v.values():
                walk(x)
        elif isinstance(v, list):
            for x in v:
                walk(x)
        elif v not in (None, ""):
            facts.append(str(v))

    data = p.model_dump()
    for private in ("compensation", "notice", "relocation", "reason_for_leaving", "work_authorization"):
        data.pop(private)
    walk(data)
    blob = " \n ".join(norm(f) for f in facts) + " \n " + " ".join(norm(short_date(f)) for f in facts)
    numbers = set(NUMBER.findall(" ".join(facts)))
    skills = find_skills("\n".join(facts))
    vocabulary = set(blob.split())
    lines = []
    for section, text in content_lines(content):
        n = norm(text)
        if not n:
            continue
        if n in blob:
            lines.append({"section": section, "text": text, "status": "VERIFIED", "why": ""})
            continue
        bad_numbers = [x for x in NUMBER.findall(text) if x not in numbers]
        bad_skills = [s for s in find_skills(text) if s not in skills]
        unknown = [w for w in n.split() if w not in vocabulary and w not in CONNECTING]
        if bad_numbers or bad_skills or section in ("header", "title"):
            why = "; ".join(filter(None, [f"number not in profile: {', '.join(bad_numbers)}" if bad_numbers else "", f"skill not in profile: {', '.join(bad_skills)}" if bad_skills else ""])) or "not in profile"
            lines.append({"section": section, "text": text, "status": "UNSUPPORTED", "why": why})
        elif unknown:
            lines.append({"section": section, "text": text, "status": "CHECK", "why": "words that aren't in the profile: " + ", ".join(unknown[:8])})
        else:
            lines.append({"section": section, "text": text, "status": "VERIFIED", "why": "combines profile facts"})
    count = lambda st: sum(x["status"] == st for x in lines)
    return {"lines": lines, "verified": count("VERIFIED"), "check": count("CHECK"), "unsupported": count("UNSUPPORTED")}


def keyword_report(content: dict, p: Profile, description: str) -> dict:
    wanted = wanted_skills(description)
    body = "\n".join(t for _, t in content_lines(content))
    used, have = find_skills(body), find_skills(profile_text(p))
    must_text, _ = split_requirements(description)
    must = find_skills(must_text)
    rows = []
    for s in sorted(wanted, key=lambda s: -wanted[s]):
        n = used.get(s, 0)
        status = "MISSING" if s not in have else "GOOD" if n >= 2 else "ONCE" if n else "NOT SHOWN"
        rows.append({"keyword": s, "used": n, "in_jd_as": skill_wording(description, s), "required": s in must, "status": status})
    proof = []
    for s in must:
        where = next((k for k, t in content_lines(content) if s in find_skills(t) and k in ("experience", "internship", "projects", "publications")), None) or ("skills" if s in used else None)
        line = next((x for x in profile_text(p).splitlines() if s in find_skills(x)), None)
        proof.append({"requirement": s, "proof": (line or "")[:180], "where": where})
    return {"keywords": rows, "requirements": proof, "missing": [s for s in must if s not in have]}
