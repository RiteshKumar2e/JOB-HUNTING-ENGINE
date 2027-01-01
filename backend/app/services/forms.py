"""Turns form questions into answers, or says who has to answer them."""
from __future__ import annotations

import re

from ..schemas import Profile
from .answers import NEEDS, READY, question_key
from .text import norm

LEFT = "LEFT FOR YOU"
OPTIONAL = "OPTIONAL"

# The engine never fills these. The user does it in the browser window.
HANDS_OFF = [
    (r"\b(?:consent|agree|i confirm|certify|declar\w+|acknowledg\w+|privacy|terms (?:and|&|of)|signature|attest|gdpr|i understand|background (?:check|verification)|reference check)\b", "Consent or legal declaration"),
    (r"\b(?:gender|sex|race|ethnic\w*|veteran|disabilit\w*|disabled|sexual|lgbt\w*|transgender|pronouns?|religion|caste|marital|date of birth|dob|age|community status|nationality)\b", "Personal or diversity question"),
    (r"\b(?:aadhaar|aadhar|pan (?:card|number|no)|passport (?:number|no)|ssn|social security|bank|ifsc|account number|driving licen[cs]e|otp|password|captcha)\b", "ID, bank or security detail"),
    (r"\b(?:criminal|convict\w*|felony|litigation|lawsuit|sanction\w*|references?|referees?)\b", "Legal or reference question"),
]
PLACES = r"\b(?:us|usa|u\.s\.?|united states|uk|united kingdom|canada|europe\w*|eu|germany|australia|singapore|uae|dubai|japan|netherlands|ireland)\b"

RULES: list[tuple[str, str]] = [
    (r"^(?:legal |given )?first name|^given name", "first_name"), (r"^(?:legal )?last name|^surname|^family name", "last_name"), (r"^(?:your )?(?:full |legal |complete )?name\b|^candidate name", "name"),
    (r"\be ?mail\b", "email"), (r"\b(?:phone|mobile|contact number|whatsapp)\b", "phone"), (r"\blinkedin\b", "linkedin"), (r"\bgithub\b", "github"), (r"\b(?:portfolio|personal (?:web)?site|website)\b", "portfolio"),
    (r"\b(?:current|present|existing)\b.*\b(?:ctc|salary|compensation|package)\b", "current_ctc"), (r"\b(?:expected|expectation|desired|expecting)\b.*\b(?:ctc|salary|compensation|package)\b|\b(?:ctc|salary|compensation)\b.*\b(?:expect\w*|requirement\w*)\b", "expected_ctc"),
    (r"\bnotice period\b", "notice"), (r"\b(?:earliest|when can you|available|availability)\b.*\b(?:start|join\w*|begin|date)\b|\b(?:joining|start) date\b|how soon can you", "joining"),
    (r"\brelocat\w+", "relocation"), (r"\b(?:authori[sz]ed|authori[sz]ation|eligible|legally|right) (?:to|for)? ?work|\bwork (?:authori[sz]ation|permit|visa)|\bvisa\b|\bsponsor\w*", "work_auth"),
    (r"\bhow did you (?:hear|find|learn|come)|\bwhere did you (?:hear|find)|source of application", "heard"),
    (r"\bwhy\b.*\b(?:leav\w+|looking for a change|switch\w*)|reason for (?:leaving|change|job change)", "why_leaving"),
    (r"\bwhy\b.*\b(?:role|position|job)\b", "why_role"), (r"\bwhy\b.*\b(?:us|company|join|work (?:at|for|with)|interested)\b|what (?:excites|interests|attracts) you", "why_company"),
    (r"\b(?:tell us about yourself|about yourself|introduce yourself|short bio|summary about you)\b", "about"), (r"\b(?:describe|tell us about|share)\b.*\bproject\b|\bproject you", "project"),
    (r"\b(?:describe|tell us about|summari[sz]e)\b.*\b(?:technical|relevant|work)? ?experience\b", "technical"),
    (r"\b(?:total|overall)\b.*\bexperience\b|^(?:years of )?(?:work |professional )?experience(?: in years)?$", "total_experience"), (r"^(?:current )?(?:location|city)\b|\bwhere are you (?:currently )?(?:based|located)|\bcurrent(?:ly)? (?:location|city|based)", "city"),
    (r"\b(?:current|present|most recent) (?:company|employer|organi[sz]ation)\b|^org$", "company"), (r"\b(?:current|present|most recent) (?:title|role|designation|position)\b", "title"),
    (r"\b(?:university|college|school|institution)\b", "university"), (r"^(?:highest )?(?:degree|qualification)\b", "degree"), (r"\b(?:cgpa|gpa)\b", "grade"), (r"^(?:country)$", "country"),
    (r"^cover letter\b|\badditional information\b", "cover"),
]
PERSONAL = {"current_ctc", "expected_ctc", "notice", "joining", "relocation", "work_auth", "why_leaving"}


def clean_label(label: str) -> str:
    return re.sub(r"\s*[*✱]+\s*$", "", " ".join((label or "").split())).strip(" :")


def classify(label: str) -> tuple[str | None, str | None]:
    """(rule key, reason it must be left for the user)"""
    low = clean_label(label).lower()
    for pat, why in HANDS_OFF:
        if re.search(pat, low):
            return None, why
    return next((key for pat, key in RULES if re.search(pat, low)), None), None


def facts(p: Profile) -> dict[str, str]:
    from .resume_builder import date_key
    first, _, last = p.personal.name.partition(" ")
    jobs = [e for t in p.tracks for e in t.experience]
    now = max((e for e in jobs if date_key(e.end)[0] == 9999), key=lambda e: date_key(e.start), default=None)
    edu = p.education[0] if p.education else None
    months = p.total_experience_months
    return {"first_name": first, "last_name": last, "name": p.personal.name, "email": p.personal.email, "phone": p.personal.phone, "linkedin": p.links.linkedin, "github": p.links.github, "portfolio": p.links.portfolio,
            "city": p.personal.city, "company": now.company if now else "", "title": now.title if now else "", "university": edu.institution if edu else "", "degree": edu.degree if edu else "", "grade": edu.grade if edu else "",
            "total_experience": "" if months is None else f"{months / 12:.1f}".rstrip("0").rstrip("."), "country": ""}


def match_option(answer: str, options: list[str]) -> str | None:
    """Only an option that says the same thing. No nearest guess."""
    a = norm(answer)
    exact = next((o for o in options if norm(o) == a), None)
    if exact:
        return exact
    if a.split()[:1] in (["yes"], ["no"]):
        hits = [o for o in options if norm(o).split()[:1] == a.split()[:1]]
        return hits[0] if len(hits) == 1 else None
    hits = [o for o in options if len(norm(o)) > 3 and norm(o) == norm(re.split(r"[,(]", answer)[0])]
    return hits[0] if len(hits) == 1 else None


def notice_option(days: int, options: list[str]) -> str | None:
    for o in options:
        low = o.lower()
        nums = [int(n) for n in re.findall(r"\d+", low)]
        if "month" in low:
            nums = [n * 30 for n in nums]
        if days == 0 and re.search(r"immediate|no notice", low):
            return o
        if not nums or days == 0 and "immediate" in " ".join(options).lower():
            continue
        if len(nums) == 2 and nums[0] <= days <= nums[1]:
            return o
        if len(nums) == 1 and (re.search(r"less than|under|within|up to|<", low) and days <= nums[0] - ("less" in low or "under" in low or "<" in low)
                               or re.search(r"more than|over|above|\+|>", low) and days > nums[0] or re.fullmatch(r"\W*\d+\s*(?:days?|months?)?\W*", low) and days == nums[0]):
            return o
    return None


def answer_field(field: dict, profile: Profile, bank: dict[str, dict]) -> dict:
    """Adds value, status and source to a field."""
    label = clean_label(field["label"])
    options, required = field.get("options") or [], field.get("required", False)
    out = {**field, "label": label, "value": "", "source": "", "why": ""}

    def unknown(why=""):
        return {**out, "status": NEEDS if required else OPTIONAL, "why": why or "Not in your profile or Answer Bank"}

    if field["type"] == "file":
        if re.search(r"(?i)resume|\bcv\b|résumé", label + " " + field.get("name", "")):
            return {**out, "status": READY, "value": "[resume]", "source": "resume"}
        return {**out, "status": LEFT if required else OPTIONAL, "why": "File only you can choose"}
    if field.get("section") == "diversity":
        return {**out, "status": LEFT, "why": "Personal or diversity question"}
    key, hands_off = classify(label)
    if hands_off:
        return {**out, "status": LEFT, "why": hands_off}
    if field["type"] in ("checkbox", "multiselect"):
        return {**out, "status": LEFT if required else OPTIONAL, "why": "Tick boxes are yours to choose"}

    own = bank.get(question_key(label))
    if own and own.get("answer"):
        value, source = own["answer"], "answer bank"
    else:
        if key == "about":
            key = "about_120" if field["type"] == "textarea" else "about_50"
        if key == "cover":
            return unknown("Optional text. Add your own if you want to")
        if key == "work_auth" and re.search(PLACES, label.lower()) and not re.search(re.search(PLACES, label.lower())[0], profile.work_authorization.lower()):
            return unknown("Asks about a country your work authorisation note doesn't mention")
        f = facts(profile)
        if key in f:
            value, source = f[key], "profile"
        elif key in bank:
            value, source = bank[key]["answer"], "profile" if key in PERSONAL else "written for this job"
        else:
            return unknown()
        if key in ("current_ctc", "expected_ctc") and field["type"] == "number":
            return unknown("The form wants a plain number. Check whether it means rupees or lakhs")
    if not value:
        return unknown()
    if options:
        chosen = notice_option(profile.notice.days, options) if key == "notice" and profile.notice.days is not None and not own else match_option(value, options)
        if not chosen:
            return {**unknown(), "why": f"None of the choices clearly matches “{value[:60]}”"}
        value = chosen
    return {**out, "status": READY, "value": value, "source": source}


STANDARD = [("name", "Full name", "text", True), ("email", "Email", "text", True), ("phone", "Phone", "text", True), ("resume", "Resume", "file", True), ("linkedin", "LinkedIn", "text", False), ("current_ctc", "Current CTC", "text", True),
            ("expected_ctc", "Expected CTC", "text", True), ("notice", "Notice period", "text", True), ("relocation", "Are you willing to relocate?", "text", False), ("about", "Tell us about yourself", "text", False),
            ("why_role", "Why this role?", "textarea", False), ("why_company", "Why do you want to join this company?", "textarea", False), ("project", "Describe a project you're proud of", "textarea", False)]


def standard_fields() -> list[dict]:
    """Likely questions, for forms that can't be read in advance and for jobs applied to by hand."""
    return [{"name": n, "label": l, "type": t, "required": r, "options": []} for n, l, t, r in STANDARD]


def overall_status(fields: list[dict]) -> str:
    return NEEDS if any(f["status"] == NEEDS for f in fields) else "PREPARED"
