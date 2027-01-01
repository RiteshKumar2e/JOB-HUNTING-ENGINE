from datetime import date

import pytest

from app.errors import AppError
from app.services import analytics, applications, commands, discovery, tracker
from app.services.automation import card_token
from app.db import now_iso, set_setting


async def add(api, company="Acme", **kw):
    r = await api.post("/api/jobs", json={"company": company, "title": "ML Engineer", "location": "Pune", "description": "Requirements:\n- Python, PyTorch", "url": "https://acme.example/job", **kw})
    assert r.status_code == 201, r.text
    return r.json()


class FakeWorker:
    """Stands in for the browser so the approval rules can be tested on their own."""

    def __init__(self):
        self.open, self.clicks, self.card, self.outcome = True, 0, None, {"outcome": "CONFIRMED", "confirmation": "Thank you for applying."}

    def is_open(self, _):
        return self.open

    async def close(self, _):
        pass

    async def snapshot(self, _):
        return {k: v for k, v in self.card.items()}

    async def submit(self, app_id, token, resume_id):
        if card_token(app_id, resume_id, self.card) != token:
            return {"outcome": "CHANGED", "card": self.card}
        self.clicks += 1
        return self.outcome


@pytest.fixture
async def filled(api, ready, monkeypatch):
    """An application whose form has been filled but whose card nobody has read."""
    w = FakeWorker()
    monkeypatch.setattr(applications, "worker", w)
    job = await add(api, apply_url="")
    app = await applications.prepare(job["id"])
    w.card = {"url": "https://acme.example/job", "rows": [{"label": "Email", "value": "asha@example.com", "required": True}], "captcha": False}
    await tracker.set_status(app["id"], "PREPARED")
    await applications.save_card(app["id"], dict(w.card))
    await tracker.set_status(app["id"], "READY FOR REVIEW")
    return app["id"], w


async def test_submit_needs_a_card_that_was_shown(filled):
    app_id, w = filled
    token = (await tracker.get_application(app_id))["review_token"]
    with pytest.raises(AppError) as e:
        await applications.submit(app_id, token)
    assert e.value.code == "NOT_REVIEWED" and w.clicks == 0


async def test_submit_happy_path_sets_follow_up(filled):
    app_id, w = filled
    card = await applications.review(app_id)
    assert card["can_submit"]
    with pytest.raises(AppError) as e:
        await applications.submit(app_id, "0" * 64)
    assert e.value.code == "REVIEW_STALE" and w.clicks == 0
    out = await applications.submit(app_id, card["review_token"])
    app = await tracker.get_application(app_id)
    assert out["outcome"] == "CONFIRMED" and app["status"] == "SUBMITTED" and app["confirmation"] == "Thank you for applying." and w.clicks == 1
    assert app["follow_up_at"] == tracker.add_working_days(tracker.today(), 6).isoformat()
    with pytest.raises(AppError):
        await applications.submit(app_id, card["review_token"])
    assert w.clicks == 1


async def test_changed_form_needs_new_approval(filled):
    app_id, w = filled
    card = await applications.review(app_id)
    w.card["rows"][0]["value"] = "other@example.com"
    with pytest.raises(AppError) as e:
        await applications.submit(app_id, card["review_token"])
    app = await tracker.get_application(app_id)
    assert e.value.code == "REVIEW_STALE" and w.clicks == 0 and app["review_shown_at"] is None and app["submit_attempted_at"] is None


async def test_unclear_result_is_never_called_success_or_retried(filled):
    app_id, w = filled
    card = await applications.review(app_id)
    w.outcome = {"outcome": "UNCLEAR", "url": ""}
    assert (await applications.submit(app_id, card["review_token"]))["outcome"] == "UNCLEAR"
    assert (await tracker.get_application(app_id))["status"] == "READY FOR REVIEW"
    with pytest.raises(AppError) as e:
        await applications.submit(app_id, card["review_token"])
    assert e.value.code == "SUBMIT_UNCLEAR" and w.clicks == 1
    assert (await applications.resolve_unclear(app_id, True))["submitted_via"] == "user"


async def test_required_blanks_block_submit(filled):
    app_id, w = filled
    w.card["rows"].append({"label": "I agree", "value": "", "required": True})
    card = await applications.review(app_id)
    assert card["blocking"] == ["I agree"] and not card["can_submit"]
    with pytest.raises(AppError) as e:
        await applications.submit(app_id, card["review_token"])
    assert e.value.code == "INCOMPLETE" and w.clicks == 0


async def test_submit_endpoint_and_command_rules(api, filled):
    app_id, w = filled
    assert (await api.post(f"/api/applications/{app_id}/submit", json={"review_token": "0" * 64, "confirm": "looks good"})).status_code == 422
    await set_setting("ranked_list", [(await tracker.get_application(app_id))["job_id"]])
    r = await api.post("/api/commands", json={"text": "SUBMIT 1"})
    assert r.status_code == 409 and r.json()["code"] == "NOT_REVIEWED"
    for text, code in (("SUBMIT", "NUMBER_NEEDED"), ("submit everything from now on", "UNKNOWN_COMMAND"), ("FILL 1,2", "ONE_AT_A_TIME")):
        assert (await api.post("/api/commands", json={"text": text})).json()["code"] == code
    assert w.clicks == 0
    assert (await api.patch(f"/api/applications/{app_id}", json={"status": "SUBMITTED"})).status_code == 409


def test_command_parsing():
    assert commands.parse("prepare 1, 3 and 4") == ("PREPARE", [1, 3, 4]) and commands.parse(" STOP ") == ("STOP", [])


async def test_numbers_refer_to_the_ranked_list(api, ready):
    job = await add(api)
    with pytest.raises(AppError):
        await discovery.numbers_to_jobs([1])
    await set_setting("ranked_list", [job["id"]])
    assert await discovery.numbers_to_jobs([1]) == [job["id"]]
    with pytest.raises(AppError):
        await discovery.numbers_to_jobs([2])


async def test_by_hand_job_from_start_to_finish(api, ready):
    job = await add(api, url="https://www.linkedin.com/jobs/view/1/", apply_url="https://www.linkedin.com/jobs/view/1/")
    assert job["route"] == "BY_HAND" and "APPLY BY HAND" in job["flags"]
    app = await applications.prepare(job["id"])
    assert app["status"] == "NEEDS YOU" or app["status"] == "PREPARED"
    with pytest.raises(AppError) as e:
        await applications.fill(app["id"], None)
    assert e.value.code == "BY_HAND_ONLY"
    pack = (await api.get(f"/api/applications/{app['id']}/paste-pack")).json()
    note = next(i for i in pack["items"] if i["label"] == "Recruiter note")["text"]
    assert len(note.split()) < 45 and pack["resume_id"]
    assert (await api.post(f"/api/applications/{app['id']}/mark-submitted", json={"applied_on": "2999-01-01"})).status_code == 400
    done = (await api.post(f"/api/applications/{app['id']}/mark-submitted", json={})).json()
    assert done["status"] == "SUBMITTED" and done["submitted_via"] == "user"
    assert "ALREADY APPLIED" in (await api.get(f"/api/jobs/{job['id']}")).json()["flags"]
    draft = (await api.post(f"/api/applications/{app['id']}/follow-up-draft")).json()
    assert len(draft["body"].split()) < 60 and "ML Engineer" in draft["body"]
    with pytest.raises(AppError) as e:
        await applications.prepare(job["id"])
    assert e.value.code == "ALREADY_APPLIED"
    t = (await analytics.report())["totals"]
    assert t["submitted"] == 1 and t["interviews"] == 0 and t["reply_rate"] == 0


async def test_answers_edit_and_left_for_you(api, ready):
    job = await add(api)
    app = await applications.prepare(job["id"])
    fields = app["fields"] + [{"name": "g", "label": "Gender", "type": "select", "required": True, "options": [], "value": "", "status": "LEFT FOR YOU", "source": "", "why": ""}]
    from app.db import dumps, get_db
    await get_db().execute("UPDATE applications SET fields=? WHERE id=?", (dumps(fields), app["id"]))
    assert (await api.put(f"/api/applications/{app['id']}/answers", json=[{"index": len(fields) - 1, "value": "x"}])).status_code == 409
    ok = await api.put(f"/api/applications/{app['id']}/answers", json=[{"index": 5, "value": "12 LPA", "remember": True}])
    assert ok.json()["fields"][5]["value"] == "12 LPA"


async def test_daily_limit_scam_and_missing_description(api, ready):
    await api.put("/api/settings/scoring", json={"daily_prepare_limit": 1})
    a, b = await add(api, "One"), await add(api, "Two")
    await applications.prepare(a["id"])
    await applications.prepare(a["id"])  # redoing today's job isn't a new one
    for job, code in ((b, "DAILY_LIMIT"), (await add(api, "Bad", description="Pay a registration fee of Rs 999 now. Python"), "SCAM_RISK"), (await add(api, "Blank", description=""), "DESCRIPTION_MISSING")):
        with pytest.raises(AppError) as e:
            await applications.prepare(job["id"])
        assert e.value.code == code


async def test_status_moves(api, ready):
    job = await add(api)
    app = await tracker.ensure(job["id"], "SHORTLISTED")
    assert (await tracker.ensure(job["id"], "SHORTLISTED"))["id"] == app["id"]
    with pytest.raises(AppError) as e:
        await tracker.set_status(app["id"], "INTERVIEW")
    assert e.value.code == "NOT_SUBMITTED"
    with pytest.raises(AppError):
        await tracker.mark_submitted(app["id"], "engine", "")
    await tracker.mark_submitted(app["id"], "user", "")
    await tracker.set_status(app["id"], "INTERVIEW")
    assert len((await api.get(f"/api/applications/{app['id']}")).json()["events"]) == 3


def test_working_days():
    assert tracker.add_working_days(date(2027, 1, 1), 6) == date(2027, 1, 11)  # a Friday


async def test_stop_cancels_running_work(api, db):
    import asyncio
    from app.services.tasks import tasks
    tid = await tasks.start("RUN", lambda p: asyncio.sleep(60))
    with pytest.raises(AppError):
        await tasks.start("RUN", lambda p: asyncio.sleep(1))
    await asyncio.sleep(0.05)
    assert (await api.post("/api/commands", json={"text": "STOP"})).json()["message"] == "Stopped: RUN"
    assert (await api.get(f"/api/tasks/{tid}")).json()["status"] == "STOPPED"


async def test_edited_profile_must_be_confirmed_again(api, ready):
    p = (await api.get("/api/profile")).json()["profile"]
    p["personal"]["city"] = "Mumbai"
    assert (await api.put("/api/profile", json=p)).json()["confirmed_at"] is None
    assert (await api.put("/api/profile", json={**p, "personal": {**p["personal"], "email": "nope"}})).status_code == 422


async def test_manual_reading(api):
    t = (await api.post("/api/jobs/read-text", json={"text": "Data Engineer at Zed Labs\nLocation: Pune\nPython and Spark needed. 8 - 12 LPA"})).json()
    assert (t["title"], t["company"], t["location"], t["posted_at"]) == ("Data Engineer", "Zed Labs", "Pune", None)
    assert "aren't opened" in (await api.post("/api/jobs/read-url", json={"url": "https://www.linkedin.com/jobs/view/1"})).json()["note"]
    for url in ("http://127.0.0.1:8000/api/profile", "http://localhost/x"):
        assert (await api.post("/api/jobs/read-url", json={"url": url})).status_code == 400


async def test_every_read_page_loads(api, ready):
    job = await add(api)
    await applications.prepare(job["id"])
    for path in ("dashboard", "analytics", "profile", "answers", "jobs", "jobs?q=ml&flag=STRETCH&show_old=true&sort=found", "jobs/ranked", f"jobs/{job['id']}", "searches", "companies", "resumes", "applications", "applications/1", "applications/1/review", "tracker/overview", "drafts", "gmail/status", "gmail/emails", "tasks", "settings/scoring", "audit", "health"):
        r = await api.get(f"/api/{path}")
        assert r.status_code == 200, (path, r.text)
    assert now_iso()


async def test_job_filters(api, ready):
    await add(api, "Alpha", title="ML Engineer", location="Pune", work_mode="hybrid", description="Requirements:\n- 1 to 2 years of experience with Python")
    await add(api, "Beta", title="Backend Developer", location="Chennai", work_mode="remote", description="Requirements:\n- 6+ years of experience with Python")
    await add(api, "Gamma", title="Data Engineer", location="100% Remote", description="Requirements:\n- Python")

    async def names(**params):
        r = await api.get("/api/jobs", params={"sort": "company", **params})
        assert r.status_code == 200, r.text
        return [j["company"] for j in r.json()["jobs"]]

    assert await names() == ["Alpha", "Beta", "Gamma"]
    assert await names(location="pune") == ["Alpha"]
    assert await names(role="engineer") == ["Alpha", "Gamma"]
    assert await names(role="engineer", location="pune", work_mode="remote") == []
    assert await names(work_mode="unstated") == ["Gamma"]
    assert await names(max_years=2) == ["Alpha", "Gamma"]
    assert await names(location="100%") == ["Gamma"]  # a % is text, not a wildcard
    assert (await api.get("/api/jobs", params={"work_mode": "moon"})).status_code == 422


async def test_automation_permissions_are_enforced(api, filled):
    app_id = filled[0] if isinstance(filled, tuple) else filled
    saved = (await api.put("/api/settings/automation", json={"read_gmail": False, "fill_forms": False, "submit_approved": False})).json()
    assert saved["fill_forms"] is False
    for path, body in (("fill", None), ("submit", {"review_token": "x" * 64, "confirm": "SUBMIT"})):
        r = await api.post(f"/api/applications/{app_id}/{path}", json=body)
        assert (r.status_code, r.json()["code"]) == (403, "NOT_PERMITTED")


async def test_database_status_hides_the_token(api, settings):
    settings(turso_database_url="libsql://mine.turso.io", turso_auth_token="very-secret")
    r = await api.get("/api/settings/database")
    assert r.json()["host"] == "mine.turso.io" and r.json()["counts"]["jobs"] == 0 and "very-secret" not in r.text


async def test_today_starts_at_local_midnight(monkeypatch, settings):
    from datetime import datetime as real
    from app.services import tracker

    class JustAfterMidnight(real):
        @classmethod
        def now(cls, tz=None):
            return real.fromisoformat("2027-01-01T18:45:00+00:00").astimezone(tz)  # 00:15 on 2 January in India

    settings(timezone="Asia/Kolkata")
    monkeypatch.setattr(tracker, "datetime", JustAfterMidnight)
    assert tracker.day_start() == "2027-01-01T18:30:00+00:00"
