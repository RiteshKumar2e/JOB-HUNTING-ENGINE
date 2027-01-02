"""The user's own data as files: tracker.xlsx, master_profile.md and answer_bank.md."""
from __future__ import annotations

from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from ..db import get_db
from ..schemas import Profile
from . import answers
from .profile import load_profile
from .tracker import SELECT

COLUMNS = [("Company", "company", 24), ("Role", "title", 34), ("City", "location", 22), ("Score", "score", 8), ("Status", "status", 18), ("Applied on", "applied_at", 13), ("Follow up on", "follow_up_at", 13),
           ("Recruiter", "recruiter", 20), ("Resume", "resume_filename", 40), ("Source", "source", 14), ("Link", "url", 46), ("Notes", "notes", 40)]


async def tracker_xlsx() -> bytes:
    rows = await get_db().execute(f"{SELECT} ORDER BY COALESCE(a.applied_at, a.updated_at) DESC")
    book = Workbook()
    sheet = book.active
    sheet.title = "Applications"
    sheet.append([c[0] for c in COLUMNS])
    for cell in sheet[1]:
        cell.font, cell.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="7B1F2E")
    for n, row in enumerate(rows, 2):
        for i, (_, key, _) in enumerate(COLUMNS, 1):
            value = row.get(key)
            cell = sheet.cell(n, i, value)
            if isinstance(value, str):
                cell.data_type = "s"  # text from job boards must never become a formula
            cell.alignment = Alignment(vertical="top", wrap_text=key == "notes")
    for i, (_, _, width) in enumerate(COLUMNS, 1):
        sheet.column_dimensions[get_column_letter(i)].width = width
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def profile_md(p: Profile, confirmed_at: str | None) -> str:
    def joined(*parts) -> str:
        return ", ".join(str(x) for x in parts if x)

    def say(v) -> str:
        return "NEEDS YOU" if v is None or v == "" else "Yes" if v is True else "No" if v is False else str(v)

    out = [f"# Master Profile: {p.personal.name}", "", f"Confirmed on {confirmed_at[:10]}." if confirmed_at else "Not confirmed yet.", "", "## Basics",
           f"- Email: {say(p.personal.email)}", f"- Phone: {say(p.personal.phone)}", f"- City: {say(p.personal.city)}", f"- Total experience in months: {say(p.total_experience_months)}"]
    out += [f"- {k.capitalize()}: {v}" for k, v in (("github", p.links.github), ("linkedin", p.links.linkedin), ("portfolio", p.links.portfolio)) if v]
    for t in p.tracks:
        out += ["", f"## {t.name} resume", "", t.summary, "", "### Skills", *(f"- {g.category}: {', '.join(g.items)}" for g in t.skills)]
        if t.experience:
            out += ["", "### Experience"]
            for e in t.experience:
                out += ["", f"**{joined(e.title, e.company, e.location)}** ({' to '.join(x for x in (e.start, e.end) if x)})", *(f"- {b}" for b in e.bullets)]
        if t.projects:
            out += ["", "### Projects"]
            for x in t.projects:
                out += ["", f"**{x.name}** {x.date}".rstrip(), *([f"- Built with {', '.join(x.tech)}"] if x.tech else []), *(f"- {b}" for b in x.bullets), *(f"- {u}" for u in x.links)]
    if p.education:
        out += ["", "## Education", *(f"- {joined(e.degree, e.institution, e.grade)} ({' to '.join(x for x in (e.start, e.end) if x)})" for e in p.education)]
    if p.certifications:
        out += ["", "## Certifications", *(f"- {joined(c.name, c.issuer, c.date)}" for c in p.certifications)]
    if p.achievements:
        out += ["", "## Achievements", *(f"- {joined(a.title, a.detail)}" for a in p.achievements)]
    if p.publications:
        out += ["", "## Publications", *(f"- {x}" for x in p.publications)]
    c, pr = p.compensation, p.preferences
    out += ["", "## Preferences", f"- Target roles: {say(', '.join(pr.target_roles))}", f"- Cities: {say(', '.join(pr.cities))}", f"- Work modes: {', '.join(pr.work_modes) or 'Any'}",
            f"- Current CTC: {'Fresher' if c.is_fresher else say(c.current_lpa)}", f"- Expected CTC in LPA: {say(c.expected_lpa)}", f"- Minimum CTC in LPA: {say(c.minimum_lpa)}", f"- Notice period in days: {say(p.notice.days)}",
            f"- Willing to relocate: {say(p.relocation.willing)}", f"- Work authorisation: {say(p.work_authorization)}"]
    return "\n".join(out) + "\n"


async def file(name: str) -> tuple[bytes, str]:
    if name == "tracker.xlsx":
        return await tracker_xlsx(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    profile, confirmed = await load_profile()
    if name == "master_profile.md":
        text = profile_md(profile, confirmed)
    else:
        bank = await answers.bank(profile)
        text = "# Answer Bank\n" + "".join(f"\n## {a['question']}\n\n{a['answer'] or 'NEEDS YOU'}\n" for a in bank.values())
    return text.encode(), "text/markdown; charset=utf-8"
