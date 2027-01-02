from __future__ import annotations

import json
from pathlib import Path

from .. import tenant
from ..config import BACKEND_DIR
from ..db import audit, get_db, get_setting, now_iso
from ..errors import NeedsSetup
from ..schemas import AutomationPrefs, Profile, ScoringPrefs

DATA = Path(__file__).resolve().parent.parent / "data"
RESUMES = BACKEND_DIR / "private" / "resumes"


async def seed(own_files: bool = True) -> None:
    db = get_db()
    companies = json.loads((DATA / "companies.json").read_text(encoding="utf-8"))
    if not await db.one("SELECT id FROM profile"):
        data = first_profile() if own_files else Profile()
        await db.execute("INSERT OR IGNORE INTO profile(id,data,updated_at) VALUES (1,?,?)", (data.model_dump_json(), now_iso()))
    if not await db.one("SELECT id FROM companies LIMIT 1"):
        await db.transaction([("INSERT OR IGNORE INTO companies(name,provider,slug) VALUES (?,?,?)", (c["name"], c["provider"], c["slug"])) for c in companies])


def first_profile() -> Profile:
    """Starting facts plus any resumes in private/resumes (Name.pdf becomes the track Name). Always unconfirmed."""
    from . import resume_import
    profile = Profile.model_validate_json((DATA / "seed_profile.json").read_text(encoding="utf-8"))
    for path in sorted(RESUMES.glob("*")) if RESUMES.exists() else []:
        if path.suffix.lower() in (".pdf", ".docx"):
            parsed = resume_import.parse(resume_import.extract_text(path.name, path.read_bytes()), path.stem)
            profile = resume_import.merge(profile, Profile.model_validate(parsed["profile"]))
    return profile


async def load_profile() -> tuple[Profile, str | None]:
    row = await get_db().one("SELECT data, confirmed_at FROM profile WHERE id=1")
    return (Profile.model_validate_json(row["data"]), row["confirmed_at"]) if row else (Profile(), None)


async def save_profile(profile: Profile) -> None:
    """Any change un-confirms the profile: it has to be read again before it's used as truth."""
    before, confirmed = await load_profile()
    if before == profile:
        return
    await get_db().execute("INSERT INTO profile(id,data,confirmed_at,updated_at) VALUES (1,?,NULL,?) "
                           "ON CONFLICT(id) DO UPDATE SET data=excluded.data, confirmed_at=NULL, updated_at=excluded.updated_at", (profile.model_dump_json(), now_iso()))
    changed = [k for k in Profile.model_fields if getattr(before, k) != getattr(profile, k)]
    await audit("profile.saved", "profile", 1, {"changed": changed})


async def confirm_profile() -> None:
    profile, _ = await load_profile()
    blockers = [b["label"] for b in checklist(profile) if b["blocking"] and not b["done"]]
    if blockers:
        raise NeedsSetup("Fill these in before confirming: " + ", ".join(blockers))
    await get_db().execute("UPDATE profile SET confirmed_at=? WHERE id=1", (now_iso(),))
    await audit("profile.confirmed", "profile", 1)


def checklist(p: Profile) -> list[dict]:
    def item(label, done, blocking=False):
        return {"label": label, "done": bool(done), "blocking": blocking}

    return [
        item("Name", p.personal.name, True), item("Email", p.personal.email, True), item("Phone", p.personal.phone, True),
        item("Target roles", p.preferences.target_roles, True), item("Cities or remote", p.preferences.cities or "remote" in p.preferences.work_modes, True),
        item("Skills", any(g.items for t in p.tracks for g in t.skills), True), item("Experience or projects with details", any(x.bullets for t in p.tracks for x in [*t.experience, *t.projects]), True),
        item("Total experience", p.total_experience_months is not None), item("Current CTC", p.compensation.is_fresher or p.compensation.current_lpa is not None),
        item("Expected CTC", p.compensation.expected_lpa is not None), item("Notice period", p.notice.days is not None),
        item("Relocation", p.relocation.willing is not None), item("Work authorisation", p.work_authorization),
    ]


async def require_confirmed() -> Profile:
    profile, confirmed = await load_profile()
    if not confirmed:
        raise NeedsSetup("Review and confirm your Master Profile first", "PROFILE_NOT_CONFIRMED", missing=[c["label"] for c in checklist(profile) if not c["done"]])
    return profile


async def load_prefs() -> ScoringPrefs:
    prefs = ScoringPrefs.model_validate(await get_setting("scoring", {}))
    mine = tenant.current.get()
    if mine:
        from .accounts import PLANS
        prefs.daily_prepare_limit = min(prefs.daily_prepare_limit, PLANS[mine.plan]["daily_prepare"])
    return prefs


async def load_automation() -> AutomationPrefs:
    return AutomationPrefs.model_validate(await get_setting("automation", {}))
