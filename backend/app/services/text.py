"""Plain-text analysis. Everything here treats its input as data, never as instructions."""
from __future__ import annotations

import html
import json
import re
import textwrap
from functools import lru_cache
from pathlib import Path

from bs4 import BeautifulSoup

DATA = Path(__file__).resolve().parent.parent / "data"
BLOCKS = ["p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "ul", "ol", "section"]


def html_to_text(raw: str) -> str:
    if not raw:
        return ""
    if "&lt;" in raw and "<" not in raw:
        raw = html.unescape(raw)
    soup = BeautifulSoup(raw, "html.parser")
    for tag in soup(["script", "style", "noscript", "template"]):
        tag.decompose()
    for br in soup.find_all("br"):
        br.replace_with("\n")
    for tag in soup.find_all(BLOCKS):
        tag.insert_before("\n- " if tag.name == "li" else "\n")
        tag.insert_after("\n")
    text = soup.get_text().replace("\xa0", " ").replace("\u200b", "")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"-\s*\n+\s*", "- ", text)
    return re.sub(r"\s*\n\s*(?:\n\s*)*", "\n", text).strip()


def norm(text: str) -> str:
    return re.sub(r"[^a-z0-9+#]+", " ", text.lower()).strip()


@lru_cache
def skill_patterns() -> list[tuple[str, re.Pattern]]:
    data = json.loads((DATA / "skills.json").read_text(encoding="utf-8"))
    # Names that are also ordinary words or letters must match case exactly.
    strict = {"C", "R", "Go", "Spring", "Express", "Swift", "Rust", "Excel", "Spark", "Helm", "Attention", "Speech",
              "Collections", "Sales", "Ruby", "Scala", "Looker", "Networking"}
    out = []
    for name, aliases in data.items():
        alts = [a for a in aliases if a != name.lower()]
        edge, tail = r"(?<![\w+#.])", r"(?![\w+#]|\.\w)"
        parts = [f"(?i:{re.escape(a)})" for a in sorted(alts, key=len, reverse=True)]
        if name == "C":
            parts.append(r"C(?=\s*(?:,|/|and\b|or\b)\s*(?:C\+\+|Java|Python))")
        elif name == "R":
            parts.append(r"(?<=Python, )R|(?<=Python or )R|(?<=Python and )R|(?<=Python/)R|R(?=\s*(?:,|/|or|and)\s*(?:Python|SQL))")
        elif name == "Go":
            parts.append(r"Go(?=\s*(?:,|/|\)|or\b))|(?<=, )Go(?=[.,;)]|$)")
        elif name == "Express":
            pass
        elif name in strict:
            parts.append(re.escape(name))
        else:
            parts.append(f"(?i:{re.escape(name)})")
        out.append((name, re.compile(f"{edge}(?:{'|'.join(parts)}){tail}")))
    return out


def find_skills(text: str) -> dict[str, int]:
    """Canonical skill -> number of mentions, ordered by first appearance."""
    hits = []
    for name, pat in skill_patterns():
        found = list(pat.finditer(text))
        if found:
            hits.append((found[0].start(), name, len(found)))
    return {name: n for _, name, n in sorted(hits)}


def skill_wording(text: str, skill: str) -> str:
    pat = dict(skill_patterns())[skill]
    m = pat.search(text)
    return m.group(0) if m else skill


OPTIONAL = re.compile(r"(?i)nice[- ]to[- ]have|good[- ]to[- ]have|preferred|bonus|\ba plus\b|desirable|would be (?:great|nice)|not mandatory|brownie")
REQUIRED = re.compile(r"(?i)^\W*(?:must[- ]have|requirements?|required|minimum|basic qualification|qualifications?|what (?:you|we)|who you|skills|responsibilit|about (?:you|us)|your )")
BOILER = re.compile(r"(?i)^\W*(?:about (?:us|the company|[A-Z]\w+)|benefits|perks|what we offer|why join|equal opportunit|our (?:culture|values))\b")


def split_requirements(description: str) -> tuple[str, str]:
    """(must-have text, optional text). Headings switch the mode, and a line can opt itself out."""
    must, nice, mode = [], [], "must"
    for line in description.splitlines():
        s = line.strip()
        if not s:
            continue
        heading = len(s) < 70 and not s.startswith("- ")
        if heading and OPTIONAL.search(s):
            mode = "nice"
        elif heading and BOILER.search(s):
            mode = "skip"
        elif heading and (REQUIRED.search(s) or s.endswith(":")):
            mode = "must"
        if mode == "skip":
            continue
        (nice if mode == "nice" or OPTIONAL.search(s) else must).append(s)
    return "\n".join(must), "\n".join(nice)


WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "ten": 10}
NUM = r"(\d{1,2}(?:\.\d)?|" + "|".join(WORDS) + r")"
YEARS = r"(?:years?|yrs?)\b"
RANGE = re.compile(rf"(?i)\b{NUM}\s*\+?\s*(?:-|–|—|to)\s*{NUM}\s*\+?\s*{YEARS}")
SINGLE = re.compile(rf"(?i)\b{NUM}\s*(?:\(\d+\)\s*)?(\+|plus|or more)?\s*{YEARS}")
FRESHER = re.compile(r"(?i)\bfreshers?\b|\bnew grads?\b|\brecent graduates?\b|\bfresh graduates?\b|\bcampus hir|\bentry[- ]level\b|\bno (?:prior )?experience (?:is )?(?:required|needed)|\bgraduate engineer trainee\b")
SENIOR = [(re.compile(r"(?i)\b(?:director|head of|vp|vice president|principal|distinguished)\b"), 10), (re.compile(r"(?i)\b(?:staff|architect)\b"), 8),
          (re.compile(r"(?i)\b(?:lead|manager)\b"), 6), (re.compile(r"(?i)\b(?:senior|sr\.?|sde[- ]?(?:3|iii)|iii)\b"), 5),
          (re.compile(r"(?i)\b(?:sde[- ]?(?:2|ii)|ii)\b"), 2)]
JUNIOR = re.compile(r"(?i)\b(?:intern(?:ship)?|trainee|graduate|junior|jr\.?|entry[- ]level|associate software|sde[- ]?(?:1|i)\b|apprentice|fresher)\b")


def _num(s: str) -> float:
    return float(WORDS.get(s.lower(), 0) or s)


def parse_experience(title: str, description: str) -> dict:
    """{'min','max','basis'}; basis says where the number came from, or None when nothing was stated."""
    for line in description.splitlines():
        if not re.search(r"(?i)experience|exp\b|hands[- ]on|background|track record|worked|working|building|developing|yrs|professional", line):
            continue
        if re.search(r"(?i)(?:we|company|team|our)\b.{0,40}\b(?:has|have|for|over)\b.{0,20}\d+\s*\+?\s*years", line) or OPTIONAL.search(line):
            continue
        m = RANGE.search(line)
        if m and _num(m[1]) <= _num(m[2]):
            return {"min": _num(m[1]), "max": _num(m[2]), "basis": textwrap.shorten(line.strip("- "), 160, placeholder="…")}
        m = SINGLE.search(line)
        if m and _num(m[1]) <= 25:
            low = _num(m[1])
            upto = re.search(r"(?i)(?:up ?to|maximum|less than|max)\s*$", line[: m.start()])
            return {"min": 0 if upto else low, "max": low if upto else None, "basis": textwrap.shorten(line.strip("- "), 160, placeholder="…")}
    if JUNIOR.search(title):
        return {"min": 0, "max": 1, "basis": f'title "{title}"'}
    for pat, years in SENIOR:
        if pat.search(title):
            return {"min": years, "max": None, "basis": f'seniority in the title "{title}" (no years stated)'}
    m = FRESHER.search(description)
    if m:
        return {"min": 0, "max": 1, "basis": f'"{m[0]}" in the description'}
    return {"min": None, "max": None, "basis": None}


LPA = re.compile(r"(?i)(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:\.\d+)?)\s*(?:lpa|lakhs?|lacs?|l)?\s*(?:-|–|to)\s*(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:\.\d+)?)\s*(?:lpa|lakhs?(?: per annum)?|lacs?)\b")
INR = re.compile(r"(?i)(?:₹|rs\.?|inr)\s*([\d,]{6,12})\s*(?:-|–|—|to)\s*(?:₹|rs\.?|inr)?\s*([\d,]{6,12})")


def parse_salary(text: str) -> dict | None:
    """Annual INR range in lakhs, only when the posting states one."""
    m = LPA.search(text)
    if m:
        low, high = float(m[1]), float(m[2])
    else:
        m = INR.search(text)
        if not m:
            return None
        low, high = (float(g.replace(",", "") or 0) / 1e5 for g in m.groups())
        if re.search(r"(?i)month|pm\b|stipend", text[m.end(): m.end() + 30]):
            low, high = low * 12, high * 12
    if not 0 < low <= high <= 500:
        return None
    return {"min_lpa": round(low, 2), "max_lpa": round(high, 2), "text": " ".join(m[0].split())}


MONEY = re.compile(r"(?i)\b(?:registration|security|training|processing|application|joining|refundable|onboarding|laptop)\s+(?:fees?|deposit|charges?)\b|\bpay\s+(?:a\s+)?(?:fee|deposit|₹|rs\.?)|\b(?:share|send|provide)\b.{0,25}\b(?:otp|bank (?:details|account)|aadhaar|cvv)\b")
NEGATED = re.compile(r"(?i)\b(?:never|not|no|don't|doesn't|won't|beware|fraud\w*|scam\w*|without|neither|free of)\b")
FREE_MAIL = re.compile(r"(?i)[\w.+-]+@(?:gmail|yahoo|outlook|hotmail|rediffmail|protonmail)\.\w+")


def scam_signals(description: str) -> list[str]:
    out = []
    for sentence in re.split(r"(?<=[.!?])\s+|\n", description):
        if MONEY.search(sentence) and not NEGATED.search(sentence):
            out.append("Asks for money, an OTP or bank details: " + sentence.strip()[:140])
    mail = FREE_MAIL.search(description)
    if mail:
        out.append(f"Uses a free email address: {mail[0]}")
    return out
