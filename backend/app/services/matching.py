"""Title and place matching used by discovery and scoring."""
from __future__ import annotations

import re

from .text import norm

ALIASES = [(r"\bml\b", "machine learning"), (r"\bai\b", "artificial intelligence"), (r"\bsde\b|\bsoftware development engineer\b|\bsoftware dev(?:eloper)?\b|\bswe\b", "software engineer"),
           (r"\bfull ?stack\b", "fullstack"), (r"\bback end\b", "backend"), (r"\bfront end\b", "frontend"), (r"\bdeveloper\b|\bprogrammer\b", "engineer"),
           (r"\bcv\b", "computer vision"), (r"\bnlp\b", "natural language processing"), (r"\bgen ?ai\b", "generative artificial intelligence"), (r"\bdev ops\b", "devops"), (r"\binternship\b", "intern")]
NOISE = {"senior", "junior", "sr", "jr", "lead", "staff", "principal", "i", "ii", "iii", "1", "2", "3", "the", "of", "and", "in", "for", "a"}


def title_tokens(title: str) -> set[str]:
    t = norm(title)
    for pat, repl in ALIASES:
        t = re.sub(pat, repl, t)
    return set(t.split()) - NOISE


def title_matches(title: str, roles: list[str]) -> str | None:
    """The first target role whose every meaningful word is in the job title."""
    have = title_tokens(title)
    return next((r for r in roles if title_tokens(r) and title_tokens(r) <= have), None)


CITY_ALIASES = [{"bengaluru", "bangalore"}, {"gurugram", "gurgaon"}, {"mumbai", "bombay"}, {"chennai", "madras"}, {"kolkata", "calcutta"},
                {"delhi", "new delhi", "delhi ncr", "ncr"}, {"pune", "poona"}, {"kochi", "cochin"}, {"thiruvananthapuram", "trivandrum"}, {"vadodara", "baroda"}]
INDIA = re.compile(r"(?i)\b(?:india|bengaluru|bangalore|gurugram|gurgaon|mumbai|chennai|kolkata|delhi|noida|pune|hyderabad|kochi|cochin|ahmedabad|jaipur|indore|chandigarh|mohali|coimbatore|"
                   r"thiruvananthapuram|trivandrum|jamshedpur|ranchi|bhubaneswar|lucknow|nagpur|surat|vadodara|visakhapatnam|mysuru|mysore|goa|patna|karnataka|maharashtra|telangana|tamil nadu|haryana|uttar pradesh|gujarat|rajasthan|kerala|west bengal|jharkhand)\b")
ELSEWHERE = re.compile(r"(?i)\b(?:us|usa|u\.s\.|united states|canada|uk|united kingdom|europe|emea|germany|france|spain|poland|ireland|brazil|mexico|latam|americas|north america|australia|singapore|japan|philippines|israel|netherlands|portugal|california|new york|texas)\b")


def city_matches(location: str, city: str) -> bool:
    loc, c = f" {norm(location)} ", norm(city)
    names = next((g for g in CITY_ALIASES if c in g), {c})
    return bool(c) and any(f" {n} " in loc for n in names)


def in_india(location: str, country: str = "") -> bool:
    return country.lower() in ("in", "india", "ind") or bool(INDIA.search(location))


def eligible_from_india(location: str, country: str, remote: bool) -> bool:
    """India-based, or remote with nothing that restricts it to another region."""
    if in_india(location, country):
        return True
    if not remote or country:
        return False
    rest = re.sub(r"(?i)remote|anywhere|worldwide|global|apac|asia|[-,()/|\s]", "", location)
    return not ELSEWHERE.search(location) and not rest


LEGAL = {"pvt", "private", "ltd", "limited", "inc", "llc", "llp", "corp", "corporation", "technologies", "technology", "software", "india", "solutions", "labs", "co", "company", "the"}


def company_key(name: str) -> str:
    words = [w for w in norm(name).split() if w not in LEGAL]
    return " ".join(words) or norm(name)


def dedupe_key(company: str, title: str) -> str:
    return f"{company_key(company)}|{norm(title)}"
