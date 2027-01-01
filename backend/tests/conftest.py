import os

for name in ("TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "APP_ACCESS_TOKEN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TOKEN_ENCRYPTION_KEY"):
    os.environ[name] = ""  # tests must never touch the real database or account

import httpx
import pytest

from app.config import get_settings
from app.db import Database, set_db
from app.main import app, prepare_database
from app.schemas import Profile
from app.services import auth, profile as profiles

from .hrana import FakeTurso

LIVE = os.environ.get("LIBSQL_TEST_URL")


@pytest.fixture
async def db(monkeypatch, tmp_path):
    monkeypatch.setattr(profiles, "RESUMES", tmp_path)  # never read the user's own resumes
    fake = None if LIVE else FakeTurso()
    database = Database(LIVE or "https://fake.turso.io", transport=fake)
    database.fake = fake
    if LIVE:
        for r in await database.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' AND name NOT LIKE 'libsql_%' ORDER BY rowid DESC"):
            await database.execute(f'DROP TABLE "{r["name"]}"')
    set_db(database)
    auth.forget_cache()
    await prepare_database()
    yield database
    await database.close()
    set_db(None)


@pytest.fixture
async def api(db):
    """Signed in as the owner."""
    await db.execute("INSERT INTO account (id, name, email, password_hash, created_at, password_changed_at) VALUES (1,'Asha','asha@example.com','00$00','2026-01-01','2026-01-01')")
    async with visitor() as client:
        client.cookies.set(auth.COOKIE, await auth.open_session())
        yield client


def visitor(ip="127.0.0.1", base="http://localhost") -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app, client=(ip, 5000)), base_url=base, headers={"X-JobHunt": "1"})


@pytest.fixture
def settings(monkeypatch):
    s = get_settings()

    def change(**kw):
        for k, v in kw.items():
            monkeypatch.setattr(s, k, v)
    return change


@pytest.fixture
def profile() -> Profile:
    return Profile.model_validate({
        "personal": {"name": "Asha Rao", "email": "asha@example.com", "phone": "+91 9000000000", "city": "Pune"},
        "total_experience_months": 8,
        "tracks": [
            {"name": "ML", "summary": "Computer Science graduate with computer vision research experience. Develops deep learning models in Python.",
             "skills": [{"category": "Languages", "items": ["Python", "SQL"]}, {"category": "ML", "items": ["PyTorch", "OpenCV", "Computer Vision", "RAG"]}],
             "experience": [{"kind": "research", "title": "Research Intern", "company": "Vision & AI Lab, IIT Pune", "start": "May 2025", "end": "Present",
                             "bullets": ["Designed a PyTorch classifier. Scored 97.5% macro-F1 on 1,800 images.", "Benchmarked the model against XGBoost baselines."]}],
             "projects": [{"name": "Helpdesk AI – Complaint Agent", "date": "Dec 2025", "bullets": ["Engineered a FastAPI pipeline with RAG over a ChromaDB vector store.", "Reduced latency from 2.5 s to 0.5 s through caching."]}]},
            {"name": "Software", "summary": "Backend software engineer building web applications with Node.js, React and Docker.",
             "skills": [{"category": "Backend", "items": ["Node.js", "FastAPI", "REST APIs", "JWT"]}, {"category": "Tools", "items": ["Docker", "Git", "Redis"]}],
             "experience": [{"kind": "internship", "title": "Web Development Intern", "company": "Webco", "location": "Remote", "start": "May 2024", "end": "July 2024", "bullets": ["Built the Node.js backend with five REST APIs and JWT authentication."]},
                            {"kind": "research", "title": "Research Intern", "company": "Vision and AI Lab, IIT Pune", "start": "May 2025", "end": "Present", "bullets": ["Trained a PyTorch model that reached 97.5% macro-F1."]}],
             "projects": [{"name": "Shipyard: Deploy Platform", "date": "Nov 2026", "tech": ["React", "Redis", "Docker"], "bullets": ["Built a platform that deploys apps straight from Git.", "Cut image transfer time from 182 s to 68 s via a layer registry."]}]},
        ],
        "education": [{"degree": "B.Tech Computer Science", "institution": "Pune University", "grade": "CGPA 8.5", "start": "August 2022", "end": "May 2026"}],
        "achievements": [{"title": "National Finalist, Code Cup 2025"}], "links": {"github": "https://github.com/asha", "linkedin": "https://linkedin.com/in/asha"},
        "preferences": {"target_roles": ["Machine Learning Engineer", "Backend Developer"], "cities": ["Pune", "Bangalore"], "work_modes": ["remote", "hybrid", "office"]},
        "compensation": {"is_fresher": True, "expected_lpa": 10, "minimum_lpa": 6}, "notice": {"days": 0}, "relocation": {"willing": True}, "work_authorization": "Indian citizen, authorised to work in India",
    })


@pytest.fixture
async def ready(db, profile):
    """A saved and confirmed profile."""
    await profiles.save_profile(profile)
    await profiles.confirm_profile()
    return profile
