import io

import pytest
from docx import Document

from app.errors import AppError
from app.schemas import Profile
from app.services import resume_builder as rb
from app.services import resume_import as ri
from app.services import resumes

ML = {"id": 1, "company": "Acme AI", "title": "Machine Learning Engineer", "description": "Requirements:\n- Python, PyTorch, computer vision\n- RAG\n- Kubernetes"}
SW = {"id": 2, "company": "Beta", "title": "Backend Engineer", "description": "Requirements:\n- Node.js, REST APIs, Docker, Redis\n- JWT"}


def make(profile, job, track=None):
    return resumes.produce(profile, job, rb.build(rb.view_for(profile, job, track), job))


def test_each_job_uses_the_right_resume(profile):
    assert rb.view_for(profile, ML).track == "ML" and rb.view_for(profile, SW).track == "Software" and rb.view_for(profile, SW, "ML").track == "ML"
    view = rb.view_for(profile, ML)
    assert [e.company for e in view.experience] == ["Vision & AI Lab, IIT Pune", "Webco"]  # the same internship isn't listed twice
    assert len(view.projects) == 2


def test_resume_is_truthful_one_page_and_readable(profile):
    content, report, pdf, docx = make(profile, ML)
    assert pdf.startswith(b"%PDF") and all(c["ok"] for c in report["checks"]), report["checks"]
    assert report["truth"]["unsupported"] == 0 and report["missing"] == ["Kubernetes"]
    text = "\n".join(t for _, t in rb.content_lines(content))
    assert "Kubernetes" not in text and "Expected" not in text and "**97.5%**" in str(content)
    keys = [s["key"] for s in content["sections"]]
    assert keys.index("summary") < keys.index("skills") < keys.index("internship") < keys.index("projects") < keys.index("education")
    d = Document(io.BytesIO(docx))
    assert d.paragraphs[0].text == "ASHA RAO" and not d.tables and not d.inline_shapes


def test_long_profiles_are_trimmed_not_overflowed(profile):
    for t in profile.tracks:
        for x in [*t.experience, *t.projects]:
            x.bullets = [f"Built module number {i} in Python, which processed records for the reporting team every single day of the week, including weekends and public holidays, and kept a full history of each change so that anyone could check it later." " Documented every step of it for the team, reviewed the results with them each week and corrected the records by hand where the source was wrong." for i in range(14)]
    _, report, _, _ = make(profile, ML)
    assert report["dropped"] and all(c["ok"] for c in report["checks"]), report["checks"]


def test_truth_check_catches_inventions(profile):
    content = rb.build(rb.view_for(profile, ML), ML)
    project = next(s for s in content["sections"] if s["key"] == "projects")["entries"][0]
    project["bullets"][0]["text"] = "Scaled it to 50000 users on Kubernetes."
    bad = [x for x in rb.verify(content, profile)["lines"] if x["status"] == "UNSUPPORTED"]
    assert len(bad) == 1 and "50000" in bad[0]["why"] and "Kubernetes" in bad[0]["why"]


def test_file_name():
    assert rb.file_stem("Asha Rao", "Acme, Inc.", "ML Engineer (Search)") == "Asha_Rao_Acme_Inc_ML_Engineer_Search_Resume"


async def test_versions_and_refused_edits(api, ready):
    job = (await api.post("/api/jobs", json={"company": "Acme", "title": "ML Engineer", "location": "Pune", "description": ML["description"]})).json()
    one = (await api.post(f"/api/jobs/{job['id']}/resume", json={})).json()
    assert one["version"] == 1 and one["content"]["track"] == "ML"
    content = one["content"]
    content["tools"] = content["tools"][:2]
    two = await api.put(f"/api/resumes/{one['id']}", json=content)
    assert two.status_code == 201 and two.json()["version"] == 2
    content["tools"] = ["Kubernetes"]
    bad = await api.put(f"/api/resumes/{one['id']}", json=content)
    assert bad.status_code == 422 and bad.json()["code"] == "UNSUPPORTED_FACTS"
    picture = await api.get(f"/api/resumes/{one['id']}/preview")
    assert picture.headers["content-type"] == "image/png" and picture.content.startswith(b"\x89PNG") and len(picture.content) < 600_000
    f = await api.get(f"/api/resumes/{one['id']}/file/pdf")
    assert f.content.startswith(b"%PDF") and "Asha_Rao_Acme_ML_Engineer_Resume.pdf" in f.headers["content-disposition"]
    assert [r["version"] for r in (await api.get(f"/api/resumes?job_id={job['id']}")).json()] == [2, 1]


RESUME = """Asha Rao
Pune, Maharashtra | +91-9000000000 | asha@example.com
linkedin.com/in/asha | github.com/asha | asha.dev
SUMMARY
Engineer who builds things.
EDUCATION
B.Tech in CS, Pune University | CGPA: 8.5/10 Aug 2022 – May 2026
TECHNICAL SKILLS
Frontend: React, Vite | Databases: MySQL, SQLite
EXPERIENCE
Web Intern, Webco, Remote May 2024 – Jul 2024
• Built five APIs for a recipe appli-
cation.
Research Intern | Vision Lab, IIT Pune | May 2025 – Present
• Trained a model.
PROJECTS
Shipyard: Platform | Live Nov 2026 – Present
React, Redis, Docker
• Built a platform.
ACHIEVEMENTS AND LEADERSHIP
• National Finalist, Code Cup 2025; Runner-up, CodeFest.
• General Secretary, Code Society, since 2026; President, 2025; Community Lead, GDG.
"""


def test_import_reads_both_common_layouts():
    p = Profile.model_validate(ri.parse(RESUME, "Software")["profile"])
    t = p.tracks[0]
    assert (p.personal.email, p.personal.city, p.links.portfolio) == ("asha@example.com", "Pune", "https://asha.dev")
    assert [(e.title, e.company, e.location, e.start) for e in t.experience] == [("Web Intern", "Webco", "Remote", "May 2024"), ("Research Intern", "Vision Lab, IIT Pune", "", "May 2025")]
    assert t.experience[0].bullets == ["Built five APIs for a recipe application."]
    assert t.projects[0].name == "Shipyard: Platform" and t.projects[0].tech == ["React", "Redis", "Docker"]
    assert [g.category for g in t.skills] == ["Frontend", "Databases"]
    assert p.education[0].institution == "Pune University" and p.education[0].grade == "CGPA 8.5/10"
    assert [(x.role, x.organisation, x.end) for x in p.leadership] == [("General Secretary", "Code Society", "Present"), ("President", "Code Society", "2025"), ("Community Lead", "GDG", "")]
    assert p.compensation.is_fresher is None and p.notice.days is None  # never inferred


def test_merge_keeps_tracks_apart_and_answers_safe(profile):
    new = Profile.model_validate(ri.parse(RESUME, "Software")["profile"])
    out = ri.merge(profile, new)
    assert [t.name for t in out.tracks] == ["ML", "Software"] and out.tracks[1].projects[0].name == "Shipyard: Platform"
    assert out.compensation == profile.compensation and sum("Code Cup" in a.title for a in out.achievements) == 1


async def test_import_endpoint_saves_nothing(api):
    d = Document()
    for line in RESUME.splitlines():
        d.add_paragraph(line)
    buf = io.BytesIO()
    d.save(buf)
    r = await api.post("/api/profile/import?track=Software", files={"file": ("cv.docx", buf.getvalue())})
    assert r.status_code == 200 and r.json()["profile"]["tracks"][-1]["name"] == "Software"
    assert (await api.get("/api/profile")).json()["profile"]["tracks"][0]["name"] == "Starter"
    with pytest.raises(AppError):
        ri.extract_text("x.pdf", b"not a pdf")


def test_links_behind_words_reach_their_own_project():
    from reportlab.pdfgen import canvas
    out = io.BytesIO()
    c = canvas.Canvas(out)
    for y, line in ((800, "Asha Rao"), (785, "asha@example.com | +91 9876543210"), (760, "PROJECTS"), (740, "Alpha | Live | GitHub Jan 2026"), (725, "• Built a small tool that people use every day."), (700, "Beta | Live Feb 2026"), (685, "• Built another tool that people use every week.")):
        c.drawString(40, y, line)
    for x, y, url in ((130, 740, "https://github.com/asha/alpha"), (80, 740, "https://alpha.example.com"), (75, 700, "https://beta.example.com")):
        c.linkURL(url, (x, y, x + 20, y + 10))
    c.save()
    alpha, beta = ri.parse(ri.extract_text("r.pdf", out.getvalue()))["profile"]["tracks"][0]["projects"]
    assert (alpha["name"], alpha["links"]) == ("Alpha", ["https://alpha.example.com", "https://github.com/asha/alpha"])
    assert (beta["name"], beta["links"]) == ("Beta", ["https://beta.example.com"])
