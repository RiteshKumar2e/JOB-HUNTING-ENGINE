import pytest

from app.schemas import Profile
from app.services import answers, forms

JOB = {"title": "Machine Learning Engineer", "company": "Acme", "source": "greenhouse", "description": "Acme builds vision systems for factories across India today.\nRequirements:\n- Python, PyTorch\n- Kubernetes"}


def ask(profile, label, type="text", required=True, options=(), bank=None, **kw):
    return forms.answer_field({"name": "q", "label": label, "type": type, "required": required, "options": list(options), **kw}, profile, bank or answers.generate(profile, JOB))


def test_generated_answers_stay_inside_limits_and_facts(profile):
    bank = answers.generate(profile, JOB)
    for key, top in (("about_50", 50), ("about_120", 120), ("why_role", 120), ("why_company", 120), ("project", 120)):
        text = bank[key]["answer"]
        assert 0 < len(text.split()) <= top and "Kubernetes" not in text, key
    assert "I designed a PyTorch classifier. I scored 97.5%" in bank["about_120"]["answer"]
    assert "Acme builds vision systems" in bank["why_company"]["answer"]
    assert bank["why_leaving"]["status"] == "NEEDS YOU"


def test_empty_profile_needs_you():
    bank = answers.generate(Profile())
    assert all(bank[k]["status"] == "NEEDS YOU" for k in ("current_ctc", "expected_ctc", "notice", "joining", "relocation", "work_auth"))


@pytest.mark.parametrize("label,value", [("First Name *", "Asha"), ("Last Name", "Rao"), ("Email", "asha@example.com"), ("LinkedIn Profile", "https://linkedin.com/in/asha"), ("What is your notice period?", "Immediately available"), ("Expected CTC (LPA)", "10 LPA"), ("University", "Pune University"), ("Current Company", "Vision & AI Lab, IIT Pune")])
def test_known_fields(profile, label, value):
    f = ask(profile, label)
    assert (f["status"], f["value"]) == ("READY", value)


@pytest.mark.parametrize("label", ["Gender", "I agree to the privacy policy", "Aadhaar number", "Have you ever been convicted of a crime?", "Do you consent to background verification?", "Veteran status", "Date of Birth", "PAN number", "Do you have a disability?"])
def test_hands_off_fields(profile, label):
    f = ask(profile, label, options=["Yes", "No"])
    assert f["status"] == "LEFT FOR YOU" and f["value"] == ""


def test_choices_are_never_guessed(profile):
    assert ask(profile, "Notice period", options=["Immediate", "Less than 30 days", "60 days"])["value"] == "Immediate"
    assert ask(profile, "Are you willing to relocate?", options=["Yes", "No"])["value"] == "Yes"
    assert ask(profile, "Are you authorised to work in India?", options=["Yes", "No"])["status"] == "NEEDS YOU"
    assert ask(profile, "Are you legally authorized to work in the United States?")["status"] == "NEEDS YOU"
    assert ask(profile, "Years of Rust experience")["status"] == "NEEDS YOU" and ask(profile, "Favourite colour", required=False)["status"] == "OPTIONAL"
    for days, want in ((15, "Less than 30 days"), (60, "60 days"), (45, None)):
        assert forms.notice_option(days, ["Immediate", "Less than 30 days", "60 days"]) == want


async def test_bank_remembers_but_not_personal_questions(api, profile):
    r = await api.put("/api/answers", json={"key": "new", "question": "Do you have a relative at Acme?", "answer": "No"})
    assert r.status_code == 200
    bank = {a["key"]: a for a in r.json()}
    f = ask(profile, "Do you have a relative at Acme? *", options=["Yes", "No"], bank=bank)
    assert (f["status"], f["value"], f["source"]) == ("READY", "No", "answer bank")
    assert (await api.put("/api/answers", json={"key": "new", "question": "What is your gender?", "answer": "x"})).status_code == 409
