from datetime import datetime, timedelta, timezone

import pytest

from app.schemas import ScoringPrefs
from app.services.scoring import score_job
from app.services.text import find_skills, parse_experience, parse_salary, scam_signals, split_requirements

NOW = datetime(2027, 1, 1, tzinfo=timezone.utc)
ago = lambda d: (NOW - timedelta(days=d)).isoformat()
JD = "Requirements:\n- 0-2 years of experience\n- Python and PyTorch\nNice to have:\n- Kubernetes"


def score(profile, prefs=None, **job):
    return score_job(profile, prefs or ScoringPrefs(), {"title": "Machine Learning Engineer", "location": "Pune", "work_mode": "office", "description": JD, "posted_at": ago(1), "route": "FORM", **job}, now=NOW)


def test_points_add_up_and_explain(profile):
    s = score(profile)
    assert {k: v["max"] for k, v in s["parts"].items()} == {"skills": 40, "experience": 20, "location": 15, "freshness": 15, "salary": 10}
    assert s["parts"]["skills"]["points"] == 34 and s["parts"]["salary"]["points"] == 5
    assert s["score"] == 89 == round(sum(p["points"] for p in s["parts"].values()), 1)
    assert all(p["why"] for p in s["parts"].values()) and s["flags"] == []


@pytest.mark.parametrize("days,points", [(1, 15), (5, 12), (20, 6), (40, 0)])
def test_freshness(profile, days, points):
    assert score(profile, posted_at=ago(days))["parts"]["freshness"]["points"] == points


def test_flags(profile):
    assert score(profile, posted_at=ago(91))["flags"] == ["OLD"]
    assert score(profile, description=JD.replace("PyTorch", "PyTorch, Kafka"))["flags"] == ["STRETCH"]
    assert "SCAM RISK" in score(profile, description=JD + "\nPay a registration fee of Rs. 500 to apply.")["flags"]
    s = score(profile, route="BY_HAND", description="", posted_at=None)
    assert s["flags"] == ["APPLY BY HAND", "NEEDS YOU"] and s["parts"]["freshness"]["points"] == 0


def test_unknown_experience_is_not_guessed(profile):
    profile.total_experience_months = None
    part = score(profile)["parts"]["experience"]
    assert part["needs_you"] and part["points"] == 10


def test_stored_experience_keeps_the_years_asked_for(profile):
    part = score(profile, description="Requirements:\n- 1 to 3 years of experience with Python")["parts"]["experience"]
    assert (part["min_years"], part["max_years"], part["max"]) == (1, 3, 20)


def test_weights_can_change(profile):
    s = score(profile, ScoringPrefs(skills=100, experience=0, location=0, freshness=0, salary=0))
    assert s["parts"]["skills"]["max"] == 100 and s["score"] == 85


def test_wishes_are_not_proof(profile):
    profile.preferences.target_roles = ["Kubernetes Engineer"]
    assert "Kubernetes" not in score(profile, description="Requirements:\n- Kubernetes")["parts"]["skills"]["matched"]


@pytest.mark.parametrize("title,text,want", [
    ("Engineer", "- 3-5 years of experience in Python", (3, 5)), ("Engineer", "Minimum 2+ yrs experience", (2, None)), ("Engineer", "At least four years of professional experience", (4, None)),
    ("Senior Engineer", "Python", (5, None)), ("ML Intern", "Python", (0, 1)), ("Engineer", "Freshers can apply", (0, 1)), ("Engineer", "Our company has been building experience for 20 years", (None, None)), ("Engineer", "Python", (None, None))])
def test_experience_parsing(title, text, want):
    r = parse_experience(title, text)
    assert (r["min"], r["max"]) == want


def test_salary_scam_and_skills():
    assert parse_salary("CTC: 12 - 18 LPA")["max_lpa"] == 18 and parse_salary("₹8,00,000 - ₹12,00,000 a year")["min_lpa"] == 8 and parse_salary("Top 10 to 20 clients") is None
    assert scam_signals("We never charge a registration fee. Beware of fraud asking for bank details.") == []
    assert scam_signals("Kindly share your bank details to proceed.") and scam_signals("Write to hr.tata@gmail.com")
    assert list(find_skills("We express interest in going to spark change, and go fast. C-level reports.")) == []
    assert set(find_skills("Go, C++, React.js, k8s and REST APIs")) == {"Go", "C++", "React", "Kubernetes", "REST APIs"}
    must, nice = split_requirements("Requirements:\n- Python\n- Docker is a plus\nAbout us\nWe use Java\nPreferred:\n- Rust")
    assert "Python" in must and "Docker" in nice and "Rust" in nice and "Java" not in must + nice


def test_one_year_short_is_a_stretch(profile):
    assert "STRETCH" in score(profile, description="Requirements:\n- Python, PyTorch\n- 1 to 3 years of experience")["flags"]
    assert "STRETCH" not in score(profile, description="Requirements:\n- Python, PyTorch\n- 4 to 6 years of experience")["flags"]
