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
BULLET = re.compile(r"^\s*(?:[•●▪◦∙‣·*]|-\s|–\s)\s*")
URL = re.compile(r"(?i)\b(?:https?://)?(?:[\w-]+\.)+(?:com|in|io|info|org|net|dev|me|ai|app|online|co|tech|xyz)(?:\.in)?(?:/[\w./~%\-#?=&]*)?(?![\w@])")


def extract_text(filename: str, data: bytes) -> str:
    if len(data) > MAX_BYTES:
        raise AppError("The file is larger than 5 MB", "FILE_TOO_LARGE", 413)
    name = filename.lower()
    try:
        if name.endswith(".pdf") and data.startswith(b"%PDF"):
            reader = PdfReader(io.BytesIO(data))
            if len(reader.pages) > 10:
                raise AppError("That PDF has more than 10 pages. Upload just the resume.")
            text = "\n".join(p.extract_text() for p in reader.pages)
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


def parse(text: str) -> dict:
    s = _sections(text)
    header = "\n".join(s["header"])
    found: dict = {"personal": {}, "links": {"other": []}}
    warnings = []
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
        parts = _clean(re.split(r"\||\t| {3,}", SPAN.sub("", head[0])))
        if len(parts) < 2 and len(head) > 1:
            parts += _clean(re.split(r"\||\t| {3,}", head[1]))
        title = parts[0] if parts else ""
        kind = "research" if "research" in title.lower() else "internship" if "intern" in title.lower() else "employment"
        found["experience"].append({"kind": kind, "title": title, "company": ", ".join(parts[1:]), "start": m[1] if m else "", "end": m[2] if m else "", "bullets": bullets})
        if not m:
            warnings.append(f"Couldn't read the dates for “{title}”")

    found["projects"] = []
    for block in _blocks(s.get("projects", [])):
        head, bullets = _bullets(block)
        if not head:
            continue
        d = SPAN.search(head[0]) or ONE_DATE.search(head[0])
        name = _clean([(head[0][: d.start()] if d else head[0])])
        found["projects"].append({"name": name[0].split(" | ")[0] if name else "", "date": d[0] if d else "", "links": _links("\n".join(head)), "bullets": bullets})

    found["education"] = []
    for line in s.get("education", []):
        m = SPAN.search(line)
        grade = re.search(r"(?i)(?:cgpa|gpa|percentage|marks)\s*:?\s*[\d.]+(?:\s*/\s*\d+|\s*%)?", line)
        rest = SPAN.sub("", line.replace(grade[0], "") if grade else line)
        parts = _clean(re.split(r"\||\t", rest))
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
        is_role = re.search(r"(?i)\b(?:president|secretary|lead|coordinator|captain|head|volunteer|ambassador|mentor)\b", line)
        for part in _clean(line.split("|")):
            if is_role:
                role, _, org = part.partition(",")
                found["leadership"].append({"role": role, "organisation": org.strip()})
            else:
                found["achievements"].append({"title": part})
    for key in ("summary", "education", "skills", "experience"):
        if not s.get(key):
            warnings.append(f"No {key} section was recognised")
    if re.search(r"[a-z]-\n[a-z]", text):
        warnings.append("Some words were split across lines and have been rejoined. Check hyphenated words in the bullets.")
    return {"profile": Profile.model_validate(found).model_dump(), "warnings": warnings}
