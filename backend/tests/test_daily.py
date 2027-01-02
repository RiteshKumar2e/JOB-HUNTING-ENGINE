import asyncio
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.errors import AppError
from app.schemas import AutomationPrefs
from app.services import applications, daily, discovery, tracker
from app.services.automation import Paused
from app.services.tasks import tasks

from .test_workflow import FakeWorker, add

IST = ZoneInfo("Asia/Kolkata")
NINE = datetime(2027, 1, 4, 9, 0, tzinfo=IST)


class Filler(FakeWorker):
    def __init__(self):
        super().__init__()
        self.filled, self.error = [], None

    async def fill(self, app_id, job, fields, resume):
        if self.error:
            raise self.error
        self.filled.append(app_id)
        return {"url": job["apply_url"], "rows": [{"label": "Email", "value": "asha@example.com", "required": True, "problem": ""}], "captcha": False}

    async def inspect(self, url):
        return [{"label": "Email", "type": "email", "required": True, "options": []}]


@pytest.fixture
def worker(monkeypatch):
    w = Filler()
    monkeypatch.setattr(applications, "worker", w)
    return w


@pytest.fixture
def search(monkeypatch):
    calls = []

    async def fake(progress, **_):
        calls.append(1)
        return {"matches": 3, "new": 2}
    monkeypatch.setattr(discovery, "run_search", fake)
    return calls


async def finish():
    while tasks.running:
        await asyncio.sleep(0.01)


@pytest.mark.parametrize("last,hour,due", [
    ({}, 7, False), ({}, 8, True), ({}, 23, True),
    ({"date": "2027-01-03", "status": "DONE", "attempts": 1}, 9, True),
    ({"date": "2027-01-04", "status": "DONE", "attempts": 1}, 9, False),
    ({"date": "2027-01-04", "status": "STOPPED", "attempts": 1}, 9, False),
    ({"date": "2027-01-04", "status": "FAILED", "attempts": 1, "started_at": NINE.isoformat()}, 9, False),
    ({"date": "2027-01-04", "status": "FAILED", "attempts": 1, "started_at": NINE.isoformat()}, 10, True),
    ({"date": "2027-01-04", "status": "INTERRUPTED", "attempts": 2, "started_at": NINE.isoformat()}, 10, True),
    ({"date": "2027-01-04", "status": "FAILED", "attempts": 3, "started_at": NINE.isoformat()}, 20, False),
])
def test_when_it_is_due(last, hour, due):
    assert daily.is_due(AutomationPrefs(), last, NINE.replace(hour=hour)) is due
    assert not daily.is_due(AutomationPrefs(daily_run=False), last, NINE.replace(hour=hour))


async def test_it_prepares_and_fills_but_never_submits(api, ready, worker, search):
    good = await add(api, apply_url="https://acme.example/apply")
    weak = await add(api, company="Farco", title="Accountant", location="Paris", description="Requirements:\n- Tally, SAP")
    scam = await add(api, company="Feeco", description="Requirements:\n- Python, PyTorch\nPay a registration fee of Rs. 500 to apply.", url="https://fee.example/job")
    assert await daily.tick(NINE) and search == []
    await finish()
    last = await daily.state()
    assert last["status"] == "DONE", last
    assert len(search) == 1 and len(last["result"]["prepared"]) == 1
    assert await tracker.for_job(weak["id"]) is None and await tracker.for_job(scam["id"]) is None
    app = await tracker.for_job(good["id"])
    assert worker.filled == [app["id"]] and app["status"] == "READY FOR REVIEW"
    assert worker.clicks == 0 and app["applied_at"] is None and app["submit_attempted_at"] is None and app["review_shown_at"] is None
    assert await daily.tick(NINE + timedelta(hours=5)) is None  # once a day
    assert await daily.tick(NINE + timedelta(days=1))
    await finish()
    assert len(search) == 2 and worker.clicks == 0


async def test_it_waits_for_a_confirmed_profile(db, search):
    assert await daily.tick(NINE) is None and await daily.state() == {}


async def test_the_daily_limit_holds(api, ready, worker, search):
    for n in range(7):
        await add(api, company=f"Acme{n}", url=f"https://acme{n}.example/job")
    await daily.tick(NINE)
    await finish()
    assert len((await daily.state())["result"]["prepared"]) == 5 == await applications.prepared_today()


async def test_steps_can_be_switched_off(api, ready, worker, search):
    job = await add(api, apply_url="https://acme.example/apply")
    for changes, status in (({"auto_prepare": False}, None), ({"auto_fill": False}, "PREPARED")):
        assert (await api.put("/api/settings/automation", json=changes)).status_code == 200
        await daily.start(NINE)
        await finish()
        app = await tracker.for_job(job["id"])
        assert (app and app["status"]) == status and worker.filled == []
    assert (await api.put("/api/settings/automation", json={"daily_time": "25:00"})).status_code == 422


async def test_a_form_that_needs_the_user_is_reported(api, ready, worker, search):
    await add(api, apply_url="https://acme.example/apply")
    worker.error = Paused("There's a CAPTCHA.")
    await daily.start(NINE)
    await finish()
    last = await daily.state()
    assert last["status"] == "DONE" and last["result"]["filled"] == [] and "CAPTCHA" in last["result"]["problems"][0] and len(last["result"]["needs_you"]) == 1


async def test_stop_lasts_for_the_day_and_a_failure_is_retried(api, ready, worker, monkeypatch):
    gate = asyncio.Event()

    async def slow(progress, **_):
        await gate.wait()
    monkeypatch.setattr(discovery, "run_search", slow)
    await daily.start(NINE)
    await asyncio.sleep(0.05)
    with pytest.raises(AppError) as e:
        await tasks.start("RUN", lambda p: slow(p))
    assert e.value.code == "ALREADY_RUNNING"
    assert (await api.post("/api/stop")).json()["stopped"] == ["DAILY"]
    assert (await daily.state())["status"] == "STOPPED" and await daily.tick(NINE + timedelta(hours=1)) is None

    async def broken(progress, **_):
        raise AppError("No connection")
    monkeypatch.setattr(discovery, "run_search", broken)
    day = NINE + timedelta(days=1)
    for n in range(3):
        assert await daily.tick(day + n * timedelta(minutes=20))
        await finish()
        assert (await daily.state())["error"] == "No connection"
    assert await daily.tick(day + timedelta(hours=3)) is None


async def test_status_route(api, ready, search, worker):
    out = (await api.get("/api/daily")).json()
    assert out["on"] and out["ready"] and out["next_at"] and out["last"] is None
    assert (await api.post("/api/daily/start")).status_code == 202
    await finish()
    assert (await api.get("/api/daily")).json()["last"]["status"] == "DONE"
