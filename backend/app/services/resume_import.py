"""Reads an uploaded resume into a proposed profile. Nothing is saved until the user has reviewed it."""
from __future__ import annotations

import io
import re
import zipfile

from docx import Document
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from ..errors import AppError
from ..schemas import Profile
from .text import norm

MAX_BYTES = 5 * 1024 * 1024
HEADINGS = [("summary", r"(?:professional |career )?(?:summary|objective|profile)|about me"), ("education", r"education(?:al qualifications?)?|academics?"),
            ("skills", r"(?:technical |core |key )?skills(?: (?:and|&) (?:tools|technologies))?|technologies"),
            ("experience", r"(?:professional |work |research |industry |relevant )?experience|employment(?: history)?|internships?|research and internship experience|work history"),
            ("projects", r"(?:key |personal |academic |selected )?projects"), ("publications", r"publications?(?: and presentations)?|research papers"),
            ("certifications", r"certifications?(?: and courses)?|licenses(?: (?:and|&) certifications)?"),
            ("achievements", r"(?:awards|achievements|honou?rs|accomplishments)(?: (?:and|&) (?:leadership|awards|achievements|honou?rs|activities))?|key achievements"),
            ("leadership", r"leadership(?: (?:and|&) (?:activities|volunteering))?|positions? of responsibility|extracurriculars?(?: activities)?")]
MONTH = r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?"
DATE = rf"(?:{MONTH}\s+\d{{4}}|\d{{1,2}}/\d{{4}}|\d{{4}}|present|current)"
SPAN = re.compile(rf"(?i)({DATE})\s*(?:-|–|—|to)\s*({DATE})")
ONE_DATE = re.compile(rf"(?i)\b({MONTH}\s+\d{{4}})\b")
ROLE = re.compile(r"(?i)^(?:(?:vice |joint )?president|general secretary|secretary|treasurer|(?:\w+ ){0,2}lead|coordinator|captain|head|volunteer|campus ambassador|mentor)\b")
BULLET = re.compile(r"^\s*(?:[•●▪◦∙‣·*]|-\s|–\s)\s*")
URL = re.compile(r"(?i)\b(?:https?://)?(?:[\w-]+\.)+(?:com|in|io|info|org|net|dev|me|ai|app|online|co|tech|xyz)(?:\.in)?(?:/[\w./~%\-#?=&]*)?(?![\w@])")

LINK_WORD = re.compile(r"(?i)(?<=\|)\s*(?:live(?: demo)?|demo|github|code|link|website)\b(?![./])")
HIDDEN = re.compile(r" ?<(https?://[^<>\s]+)>")


def _hidden_links(reader: PdfReader, text: str) -> str:
    """Write the address after words such as “Live” and “GitHub” that only carry it as a link.

    Both are in reading order. If their numbers differ, which is whose isn't certain, so nothing is added."""
    urls = []
    for n, page in enumerate(reader.pages):
        for ref in page.get("/Annots") or []:
            note = ref.get_object()
            url, box = str((note.get("/A") or {}).get("/URI") or ""), note.get("/Rect")
            shown = re.sub(r"^https?://(?:www\.)?", "", url).rstrip("/")
            if url.startswith(("http://", "https://")) and box and shown not in text:
                urls.append((n, -round(float(box[1]) / 4), float(box[0]), url))
    words = list(LINK_WORD.finditer(text))
    if len(words) != len(urls):
        return text
    for word, (*_, url) in reversed(list(zip(words, sorted(urls)))):
        text = f"{text[:word.end()]} <{url}>{text[word.end():]}"
    return text


def extract_text(filename: str, data: bytes) -> str:
    if len(data) > MAX_BYTES:
        raise AppError("The file is larger than 5 MB", "FILE_TOO_LARGE", 413)
    name = filename.lower()
    try:
        if name.endswith(".pdf") and data.startswith(b"%PDF"):
            reader = PdfReader(io.BytesIO(data))
            if len(reader.pages) > 10:
                raise AppError("That PDF has more than 10 pages. Upload just the resume.")
            text = _hidden_links(reader, "\n".join(p.extract_text() for p in reader.pages))
        elif name.endswith(".docx") and data.startswith(b"PK"):
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                if sum(i.file_size for i in z.infolist()) > 50 * 1024 * 1024:
                    raise AppError("That Word file expands to an unreasonable size")
            doc = Document(io.BytesIO(data))
            text = "\n".join(("• " if "List" in (p.style.name or "") else "") + p.text for p in doc.paragraphs)
            text += "".join("\n" + " | ".join(dict.fromkeys(c.text for c in row.cells)) for t in doc.tables for row in t.rows)
        else:
            raise AppError("Upload a PDF or .docx file")
    except (PyPdfError, zipfile.BadZipFile, KeyError, ValueError) as exc:
        raise AppError("The file couldn't be read. Try exporting it again.") from exc
    if len(text.strip()) < 80:
        raise AppError("No text found in the file. It may be a scanned image; upload a text PDF or Word file.")
    return text


def _sections(text: str) -> dict[str, list[str]]:
    out, current = {"header": []}, "header"
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        key = next((k for k, pat in HEADINGS if len(line) < 50 and re.fullmatch(rf"(?i)(?:{pat})\s*:?", line)), None)
        if key:
            current = key
            out.setdefault(key, [])
        else:
            out[current].append(line)
    return out


def _join(a: str, b: str) -> str:
    return a[:-1] + b if re.search(r"[a-z]-$", a) and b[:1].islower() else f"{a} {b}"


def _bullets(lines: list[str]) -> tuple[list[str], list[str]]:
    """Split a block into (lines before the first bullet, bullets with wrapped lines joined)."""
    head, bullets = [], []
    for line in lines:
        if BULLET.match(line):
            bullets.append(BULLET.sub("", line))
        elif bullets:
            bullets[-1] = _join(bullets[-1], line)
        else:
            head.append(line)
    return head, bullets


def _blocks(lines: list[str]) -> list[list[str]]:
    """A new entry starts at a dated line that isn't a bullet and isn't the tail of one."""
    blocks: list[list[str]] = []
    for line in lines:
        dated = not BULLET.match(line) and (SPAN.search(line) or (ONE_DATE.search(line) and ("|" in line or len(line) < 90))) and not line.rstrip().endswith(".")
        if dated or not blocks:
            blocks.append([])
        blocks[-1].append(line)
    return blocks


def _clean(parts: list[str]) -> list[str]:
    return [p for p in (x.strip(" ,|–—-\t") for x in parts) if p]


def _links(text: str) -> list[str]:
    return [u if "://" in u else "https://" + u for u in dict.fromkeys(m[0].rstrip("./") for m in URL.finditer(text))]


def parse(text: str, track: str = "Resume") -> dict:
    s = _sections(text)
    header = "\n".join(s["header"])
    found: dict = {"personal": {}, "links": {"other": []}}
    warnings, unplaced = [], []
    if s["header"]:
        found["personal"]["name"] = s["header"][0].title() if s["header"][0].isupper() else s["header"][0]
    mail = re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", header)
    phone = re.search(r"\+?\d[\d\s()-]{8,16}\d", header)
    if mail:
        found["personal"]["email"] = mail[0]
    if phone:
        found["personal"]["phone"] = phone[0]
    for line in s["header"][1:4]:
        first = re.split(r"\s*\|\s*", line)[0]
        if re.fullmatch(r"[A-Za-z .]+,\s*[A-Za-z .]+", first):
            found["personal"]["city"] = first.split(",")[0]
            break
    for u in _links(header.replace(mail[0], "") if mail else header):
        low = u.lower()
        key = "linkedin" if "linkedin.com" in low else "github" if "github.com" in low else None
        if key:
            found["links"][key] = u
        elif "orcid" not in low and "portfolio" not in found["links"]:
            found["links"]["portfolio"] = u
        else:
            found["links"]["other"].append(u)
    if s.get("summary"):
        out = s["summary"][0]
        for line in s["summary"][1:]:
            out = _join(out, line)
        found["summary"] = out

    found["skills"] = []
    # "Frontend: React, Vite | Databases: MySQL" is two rows on one line.
    s["skills"] = [part for line in s.get("skills", []) for part in re.split(r"\s*\|\s*(?=[A-Z][\w ]+:\s)", line)]
    for line in s.get("skills", []):
        line = BULLET.sub("", line)
        cat, sep, items = line.partition(":")
        if sep and len(cat) < 45:
            found["skills"].append({"category": cat.strip(), "items": _clean(re.split(r"[,|;]", items.replace("RDBMS:", "")))})
        elif found["skills"]:
            found["skills"][-1]["items"] += _clean(re.split(r"[,|;]", line))
        else:
            found["skills"].append({"category": "Skills", "items": _clean(re.split(r"[,|;]", line))})

    found["experience"] = []
    for block in _blocks(s.get("experience", [])):
        head, bullets = _bullets(block)
        if not head:
            continue
        m = SPAN.search(head[0])
        rest = SPAN.sub("", head[0])
        piped = "|" in rest
        parts = _clean(re.split(r"\||\t| {3,}" if piped else r",|\t| {3,}", rest))
        used = 1
        if len(parts) < 2 and len(head) > 1:
            parts += _clean(re.split(r"\||\t| {3,}", head[1]))
            used = 2
        unplaced += head[used:]
        place = parts.pop() if len(parts) > 2 and parts[-1].lower() in ("remote", "hybrid", "onsite", "on-site") else ""
        title = parts[0] if parts else ""
        kind = "research" if "research" in title.lower() else "internship" if "intern" in title.lower() else "employment"
        found["experience"].append({"kind": kind, "title": title, "company": ", ".join(parts[1:]), "location": place, "start": m[1] if m else "", "end": m[2] if m else "", "bullets": bullets})
        if not m:
            warnings.append(f"Couldn't read the dates for “{title}”")

    found["projects"] = []
    label = re.compile(r"(?i)\s*\|\s*(?:live(?: demo)?|demo|github|code|link|website)\b")
    for block in _blocks(s.get("projects", [])):
        head, bullets = _bullets(block)
        if not head:
            continue
        hidden = HIDDEN.findall("\n".join(head))
        head, bullets = [HIDDEN.sub("", h) for h in head], [HIDDEN.sub("", b) for b in bullets]
        d = SPAN.search(head[0]) or ONE_DATE.search(head[0])
        name = _clean([label.sub("", head[0][: d.start()] if d else head[0])])
        plain = [h for h in head[1:] if not URL.search(h)]
        tech = _clean(re.split(r"[,|]", plain[0])) if plain and plain[0].count(",") >= 2 else []
        unplaced += plain[1 if tech else 0:]
        found["projects"].append({"name": name[0].split(" | ")[0] if name else "", "date": d[0] if d else "", "tech": tech, "links": list(dict.fromkeys(hidden + _links("\n".join(h for h in head if h not in plain)))), "bullets": bullets})

    found["education"] = []
    for line in s.get("education", []):
        m = SPAN.search(line)
        grade = re.search(r"(?i)(?:cgpa|gpa|percentage|marks)\s*:?\s*[\d.]+(?:\s*/\s*\d+|\s*%)?", line)
        rest = SPAN.sub("", line.replace(grade[0], "") if grade else line)
        parts = _clean(re.split(r"\||\t", rest))
        if len(parts) == 1 and "," in parts[0]:
            parts = _clean(parts[0].split(","))
        if parts and (m or grade) and len(parts) >= 2:
            found["education"].append({"degree": parts[0], "institution": parts[1], "location": parts[2] if len(parts) > 2 else "", "grade": re.sub(r"\s*:\s*", " ", grade[0]) if grade else "", "start": m[1] if m else "", "end": m[2] if m else ""})
        elif found["education"] and grade:
            found["education"][-1]["grade"] = grade[0]
        else:
            found["education"].append({"degree": parts[0] if parts else line, "institution": parts[1] if len(parts) > 1 else "", "start": m[1] if m else "", "end": m[2] if m else ""})

    lines = lambda key: (lambda hb: hb[1] or hb[0])(_bullets(s.get(key, [])))
    found["publications"] = lines("publications")
    found["certifications"] = [{"name": x} for x in lines("certifications")]
    found["achievements"], found["leadership"] = [], []
    for line in lines("achievements") + lines("leadership"):
        org = ""
        for part in _clean(re.split(r"[|;]", line.rstrip("."))):
            if not ROLE.match(part):
                found["achievements"].append({"title": part})
                continue
            m = SPAN.search(part) or re.search(r"(?i)\b(since )?((?:19|20)\d\d)\b", part)
            bits = _clean((part.replace(m[0], "") if m else part).split(","))
            org = ", ".join(bits[1:]) or org  # "President, 2025" after "Secretary, Society" is the same society
            start = end = ""
            if m:
                start, end = (m[1], m[2]) if m.re is SPAN else (m[2], "Present" if m[1] else m[2])
            found["leadership"].append({"role": bits[0], "organisation": org, "start": start, "end": end})
    if unplaced:
        warnings.append("Not imported, add it by hand if you need it: " + " / ".join(HIDDEN.sub(r" \1", u) for u in unplaced))
    for key in ("summary", "education", "skills", "experience"):
        if not s.get(key):
            warnings.append(f"No {key} section was recognised")
    if re.search(r"[a-z]-\n[a-z]", text):
        warnings.append("Some words were split across lines and have been rejoined. Check hyphenated words in the bullets.")
    found["tracks"] = [{"name": track, **{k: found.pop(k) for k in ("summary", "skills", "experience", "projects") if k in found}}]
    return {"profile": Profile.model_validate(found).model_dump(), "warnings": warnings}


COMMON = {"hackathon", "finalist", "national", "runner", "up", "rank", "2nd", "1st", "3rd", "position", "online", "offline", "aju", "arka", "jain", "university", "teams", "top", "global"}


def _overlaps(a: str, b: str) -> bool:
    """Same award or paper worded differently: the distinctive words of the shorter one are in the longer one."""
    words = lambda s: {w for w in norm(s).split() if w not in COMMON and not w.isdigit() and len(w) > 2}
    x, y = sorted((words(a), words(b)), key=len)
    return norm(a) == norm(b) or (bool(x) and len(x & y) / len(x) >= 0.85)


def merge(current: Profile, new: Profile) -> Profile:
    """Add an imported resume. Its tracks replace tracks of the same name; shared lists gain only what's new.
    Personal answers (CTC, notice, preferences) are never touched."""
    out = current.model_copy(deep=True)
    for t in new.tracks:
        at = next((i for i, x in enumerate(out.tracks) if x.name.lower() == t.name.lower()), None)
        if at is None:
            out.tracks.append(t)
        else:
            out.tracks[at] = t
    if new.tracks:  # the placeholder is only there until a real resume arrives
        out.tracks = [t for t in out.tracks if t.name != "Starter"]
    for group in ("personal", "links"):
        target, source = getattr(out, group), getattr(new, group)
        for field in type(source).model_fields:
            if getattr(source, field) and not getattr(target, field):
                setattr(target, field, getattr(source, field))
    for e in new.education:
        twin = next((x for x in out.education if norm(x.institution) == norm(e.institution)), None)
        if twin is None:
            out.education.append(e)
        else:
            for field in type(e).model_fields:
                if not getattr(twin, field):
                    setattr(twin, field, getattr(e, field))
    out.publications += [x for x in new.publications if not any(_overlaps(x, y) for y in out.publications)]
    out.certifications += [x for x in new.certifications if not any(_overlaps(x.name, y.name) for y in out.certifications)]
    for a in new.achievements:
        same = [y for y in out.achievements if _overlaps(f"{a.title} {a.detail}", f"{y.title} {y.detail}")]
        if not same:
            out.achievements.append(a)
        elif len(a.title + a.detail) > len(same[0].title + same[0].detail):
            out.achievements[out.achievements.index(same[0])] = a  # keep the fuller wording
    for l in new.leadership:
        twin = next((y for y in out.leadership if norm(y.role) == norm(l.role)), None)
        if twin is None:
            out.leadership.append(l)
        elif not (twin.start or twin.end):
            twin.start, twin.end = l.start, l.end
    return out
