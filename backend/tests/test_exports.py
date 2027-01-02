from io import BytesIO

from openpyxl import load_workbook

from app.services import tracker
from app.services.matching import closer_titles

from .test_workflow import add


async def test_tracker_file(api, ready):
    job = await add(api, company="=HYPERLINK(1)")
    app = await tracker.ensure(job["id"], "SHORTLISTED")
    await tracker.mark_submitted(app["id"], "user", "")
    r = await api.get("/api/export/tracker.xlsx")
    sheet = load_workbook(BytesIO(r.content)).active
    assert r.status_code == 200 and "tracker.xlsx" in r.headers["content-disposition"]
    assert [c.value for c in sheet[1]][:2] == ["Company", "Role"] and sheet["A2"].value == "=HYPERLINK(1)" and sheet["A2"].data_type != "f"


async def test_text_files(api, ready):
    text = (await api.get("/api/export/master_profile.md")).text
    assert text.startswith("# Master Profile: Asha Rao") and "- Expected CTC in LPA: 10" in text and "97.5% macro-F1" in text
    assert "## " in (await api.get("/api/export/answer_bank.md")).text
    assert (await api.get("/api/export/.env")).status_code == 422


async def test_assessment_and_withdrawn(api, ready):
    app = await tracker.ensure((await add(api))["id"], "SHORTLISTED")
    await tracker.mark_submitted(app["id"], "user", "")
    for status in ("ASSESSMENT", "INTERVIEW", "WITHDRAWN"):
        assert (await api.patch(f"/api/applications/{app['id']}", json={"status": status})).status_code == 200, status
    assert "ALREADY APPLIED" in (await api.get(f"/api/jobs/{app['job_id']}")).json()["flags"]


def test_closer_titles():
    seen = ["Machine Learning Scientist", "Senior Machine Learning Scientist - Ads", "Learning Designer", "Accountant", "Machine Learning Engineer"]
    assert closer_titles(seen, ["Machine Learning Engineer"]) == ["Machine Learning Scientist", "Learning Designer"]
