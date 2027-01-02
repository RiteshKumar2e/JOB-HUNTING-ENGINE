"""Three invented people share one installation. None of them can reach another's data."""
import asyncio
import io
import json
import re
import zipfile

import httpx
import pytest
from cryptography.fernet import Fernet

from app import db as database, tenant
from app.db import Database
from app.errors import AppError
from app.main import app
from app.services import accounts, daily, discovery, mail, profile as profiles, provision
from app.services.tasks import tasks

from .hrana import FakeTurso
from .test_daily import NINE, finish

PASSWORD = "correct horse battery"
PEOPLE = ("asha", "bilal", "chitra")


@pytest.fixture
async def site(settings, monkeypatch, tmp_path):
    """An installation with accounts. Each database address gets a store of its own."""
    settings(multi_user=True, accounts_database_url="https://accounts.test", turso_api_token="t", turso_org="org", owner_email="owner@example.com", turso_database_url="https://owner.test",
             token_encryption_key=Fernet.generate_key().decode(), smtp_host="smtp.test", mail_from="JobHunt <hello@example.com>")
    monkeypatch.setattr(profiles, "RESUMES", tmp_path)
    stores, box, calls = {}, [], []
    monkeypatch.setattr(accounts, "Database", lambda url, token="": Database(url, token, transport=stores.setdefault(url, FakeTurso())))

    async def send(to, subject, body):
        box.append((to, subject, body))
    monkeypatch.setattr(mail, "send", send)

    def turso(request):
        calls.append((request.method, request.url.path))
        if request.url.path.endswith("/tokens"):
            return httpx.Response(200, json={"jwt": "token-" + request.url.path.split("/")[-3]})
        if request.method == "POST":
            return httpx.Response(200, json={"database": {"Hostname": json.loads(request.content)["name"] + ".turso.test"}})
        return httpx.Response(200, json={})
    monkeypatch.setattr(provision, "transport", httpx.MockTransport(turso))
    monkeypatch.setattr(accounts, "_scrypt", lambda p, salt: (p + salt.hex()).encode()[:64])  # the real one is tested below
    await accounts.setup()
    site = type("Site", (), {"stores": stores, "box": box, "calls": calls})
    yield site
    while tasks.running:
        for _, t in list(tasks.running.values()):
            t.cancel()
        await asyncio.sleep(0.01)
    await accounts.close()


def browser(**headers) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app, client=("203.0.113.9", 5000)), base_url="https://jobhunt.test", headers={"X-JobHunt": "1", **headers})


def link(site) -> str:
    return re.search(r"#(\S+)", site.box[-1][2])[1]


async def join(site, who: str) -> httpx.AsyncClient:
    c, email = browser(), f"{who}@example.com"
    assert (await c.post("/api/auth/register", json={"name": who.title(), "email": email, "password": PASSWORD})).status_code == 202
    assert (await c.post("/api/auth/login", json={"email": email, "password": PASSWORD})).json()["code"] == "NOT_VERIFIED"
    assert (await c.post("/api/auth/verify", json={"token": link(site)})).status_code == 200
    r = await c.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200 and "httponly" in r.headers["set-cookie"].lower() and "samesite=lax" in r.headers["set-cookie"].lower()
    return c


@pytest.fixture
async def people(site, profile):
    """Each has a confirmed profile, one job and one prepared application."""
    out = {}
    for who in PEOPLE:
        c = out[who] = await join(site, who)
        mine = profile.model_copy(deep=True)
        mine.personal.name, mine.personal.email = f"{who.title()} Private", f"{who}@example.com"
        mine.links.github, mine.links.linkedin = f"https://github.com/{who}", f"https://linkedin.com/in/{who}"
        assert (await c.put("/api/profile", json=mine.model_dump(mode="json"))).status_code == 200
        assert (await c.post("/api/profile/confirm")).status_code == 200
        r = await c.post("/api/jobs", json={"company": f"{who.title()} Target", "title": "ML Engineer", "location": "Pune", "description": "Requirements:\n- Python, PyTorch", "url": f"https://{who}.example/job"})
        assert r.status_code == 201, r.text
        assert (await c.post("/api/applications/prepare", json={"job_ids": [r.json()["id"]]})).status_code == 202
        await finish()
    return out


async def test_nobody_sees_anyone_else(site, people):
    paths = ("profile", "answers", "jobs", "jobs/1", "jobs/ranked", "dashboard", "analytics", "applications", "applications/1", "applications/1/paste-pack", "tracker/overview", "resumes", "resumes/1", "searches", "drafts",
             "gmail/status", "gmail/emails", "tasks", "tasks/1", "audit", "daily", "settings/automation", "settings/scoring", "settings/database", "phone", "account", "export/master_profile.md", "export/answer_bank.md", "companies")
    for who, c in people.items():
        seen = ""
        for p in paths:
            r = await c.get(f"/api/{p}")
            assert r.status_code == 200, (p, r.text)
            seen += r.text
        assert f"{who.title()} Private" in seen and f"{who.title()} Target" in seen
        for other in set(PEOPLE) - {who}:
            assert other not in seen.lower(), (who, other)
    assert len({u for u in site.stores if "jobhunt-" in u}) == 3
    texts = {u: "\n".join(s.db.iterdump()).lower() for u, s in site.stores.items()}
    for u, text in texts.items():
        if "jobhunt-" in u:
            assert sum(f"{w} private" in text for w in PEOPLE) == 1
    assert not any(f"{w} private" in texts["https://accounts.test"] or PASSWORD in texts["https://accounts.test"] for w in PEOPLE)


async def test_changes_stay_with_their_owner(people):
    a, b = people["asha"], people["bilal"]
    await a.put("/api/settings/automation", json={"daily_time": "21:30"})
    await a.patch("/api/applications/1", json={"notes": "only for asha"})
    await a.post("/api/applications/1/mark-submitted", json={})
    assert (await b.get("/api/settings/automation")).json()["daily_time"] == "08:00"
    theirs = (await b.get("/api/applications/1")).json()
    assert theirs["notes"] == "" and theirs["status"] != "SUBMITTED"
    assert (await b.get("/api/applications/99")).status_code == 404


async def test_background_work_and_stop_are_separate(people, monkeypatch):
    gate = asyncio.Event()

    async def slow(progress, **_):
        await gate.wait()
        await progress("searched for " + (await profiles.load_profile())[0].personal.name)
        return {"matches": 0, "new": 0}
    monkeypatch.setattr(discovery, "run_search", slow)
    a, b = people["asha"], people["bilal"]
    for c in (a, b):  # both at once: one person's search never blocks another's
        assert (await c.post("/api/commands", json={"text": "RUN"})).status_code == 200
    assert (await a.post("/api/stop")).json()["stopped"] == ["RUN"]
    assert len(tasks.running) == 1
    gate.set()
    await finish()
    assert (await a.get("/api/tasks")).json()[0]["status"] == "STOPPED"
    done = (await b.get("/api/tasks")).json()[0]
    assert done["status"] == "DONE" and "Bilal Private" in done["log"][-1]["message"]


async def test_daily_runs_for_everyone_in_their_own_data(people, monkeypatch):
    ran = []

    async def search(progress, **_):
        ran.append((await profiles.load_profile())[0].personal.name)
        return {"matches": 0, "new": 0}
    monkeypatch.setattr(discovery, "run_search", search)
    await people["chitra"].put("/api/settings/automation", json={"daily_run": False})
    await daily.tick_everyone(NINE)
    await finish()
    await daily.tick_everyone(NINE)
    await finish()
    assert sorted(ran) == ["Asha Private", "Bilal Private"]
    await accounts.pause(True)
    await daily.tick_everyone(NINE.replace(day=5))
    assert len(ran) == 2
    await accounts.pause(False)


async def test_without_an_account_there_is_no_database(site):
    with pytest.raises(AppError) as e:
        database.get_db()
    assert e.value.code == "SIGN_IN" and tenant.current.get() is None
    async with browser() as c:
        for r in app.routes:
            path = getattr(r, "path", "")
            if path.startswith("/api/") and "{" not in path and path not in ("/api/docs", "/api/openapi.json", "/api/health") and not path.startswith("/api/auth"):
                for method in r.methods - {"HEAD"}:
                    got = await c.request(method, path)
                    assert got.status_code == 401, (method, path, got.status_code)
        assert (await c.get("/api/health")).json()["accounts"] is True
        assert (await c.get("/api/profile", headers={"Cookie": "jobhunt_session=made-up"})).status_code == 401


async def test_phone_reaches_only_its_owner(people):
    code = (await people["asha"].post("/api/phone")).json()["code"]
    async with browser(**{"X-Access-Token": code}) as phone:
        assert "Asha Private" in (await phone.get("/api/profile")).text
        for path in ("/api/account", "/api/phone", "/api/admin", "/api/account/export"):
            assert (await phone.get(path)).status_code == 403
        await people["asha"].delete("/api/phone")
        assert (await phone.get("/api/profile")).status_code == 401


async def test_password_reset_signs_everyone_out(site, people):
    c = browser()
    for email in ("asha@example.com", "nobody@example.com"):
        before = len(site.box)
        r = await c.post("/api/auth/forgot", json={"email": email})
        await asyncio.sleep(0.01)
        assert r.status_code == 202 and r.json()["message"].startswith("If that address") and len(site.box) - before == (email[0] == "a")
    token = link(site)
    assert (await c.post("/api/auth/reset", json={"token": token, "password": "short"})).status_code == 422
    assert (await c.post("/api/auth/reset", json={"token": token, "password": "another long password"})).status_code == 200
    assert (await c.post("/api/auth/reset", json={"token": token, "password": "another long password"})).json()["code"] == "LINK_EXPIRED"
    assert (await people["asha"].get("/api/profile")).status_code == 401 and (await people["bilal"].get("/api/profile")).status_code == 200
    assert (await c.post("/api/auth/login", json={"email": "asha@example.com", "password": PASSWORD})).json()["code"] == "WRONG_LOGIN"


async def test_registering_a_taken_address_changes_nothing(site, people):
    c = browser()
    r = await c.post("/api/auth/register", json={"name": "Mallory", "email": "ASHA@example.com", "password": "an attacker's password"})
    assert r.status_code == 202 and "already have" in site.box[-1][1]
    assert (await c.post("/api/auth/login", json={"email": "asha@example.com", "password": "an attacker's password"})).status_code == 401


async def test_guessing_is_slowed_down(site, people):
    c = browser()
    codes = [(await c.post("/api/auth/login", json={"email": "asha@example.com", "password": "wrong guess"})).status_code for _ in range(10)]
    assert 429 in codes and 200 not in codes


async def test_writes_need_the_header(people):
    a = people["asha"]
    assert (await a.post("/api/profile/confirm", headers={"X-JobHunt": ""})).status_code == 403
    assert (await a.post("/api/auth/logout", headers={"X-JobHunt": ""})).status_code == 403


async def test_sessions_can_be_ended(people):
    a, second = people["asha"], browser()
    await second.post("/api/auth/login", json={"email": "asha@example.com", "password": PASSWORD})
    assert len((await a.get("/api/account")).json()["sessions"]) == 2
    await a.delete("/api/account/sessions/others")
    assert (await second.get("/api/profile")).status_code == 401 and (await a.get("/api/profile")).status_code == 200
    await a.post("/api/auth/logout")
    assert (await a.get("/api/profile")).status_code == 401


async def test_export_and_delete(site, people):
    a = people["asha"]
    z = zipfile.ZipFile(io.BytesIO((await a.get("/api/account/export")).content))
    assert "Asha Private" in z.read("data/profile.json").decode() and any(n.startswith("resumes/") for n in z.namelist())
    assert not any("oauth" in n for n in z.namelist())
    assert (await a.post("/api/account/delete", json={"password": "not it"})).status_code == 403
    assert (await a.post("/api/account/delete", json={"password": PASSWORD})).status_code == 200
    assert len([c for c in site.calls if c[0] == "DELETE"]) == 1
    assert (await a.get("/api/profile")).status_code == 401 and "Bilal Private" in (await people["bilal"].get("/api/profile")).text
    assert not await accounts.control().execute("SELECT id FROM accounts WHERE email='asha@example.com'")


async def test_owner_keeps_the_old_database_and_is_admin(site, people):
    owner = await join(site, "owner")
    assert (await owner.get("/api/profile")).status_code == 200 and "https://owner.test" in site.stores
    report = (await owner.get("/api/admin")).json()
    assert report["accounts"] == 4 and "example.com" not in json.dumps(report)
    assert (await people["asha"].get("/api/admin")).status_code == 404
    assert (await owner.put("/api/admin/automation", json={"paused": True})).json()["automation_paused"]
    await owner.put("/api/admin/automation", json={"paused": False})
    assert (await owner.post("/api/account/delete", json={"password": PASSWORD})).status_code == 200
    assert not [c for c in site.calls if c[0] == "DELETE"]  # what was there before accounts is never removed


async def test_the_plan_caps_preparing(people):
    a = people["asha"]
    scoring = (await a.get("/api/settings/scoring")).json()
    await a.put("/api/settings/scoring", json={**{k: v for k, v in scoring.items() if k != "rescored"}, "daily_prepare_limit": 50})
    assert (await a.get("/api/dashboard")).json()["daily_limit"] == 5


async def test_closed_until_it_can_send_email(site, settings):
    settings(smtp_host="")
    async with browser() as c:
        assert (await c.post("/api/auth/register", json={"name": "A", "email": "a@example.com", "password": PASSWORD})).json()["code"] == "MAIL_NOT_CONFIGURED"


async def test_passwords_are_hashed():
    stored = await accounts.hash_password(PASSWORD)
    assert PASSWORD not in stored and await accounts.check_password(PASSWORD, stored) and not await accounts.check_password("x", stored) and not await accounts.check_password("", None)


async def test_no_account_routes_for_one_person(api):
    assert (await api.get("/api/account")).status_code == 404 and (await api.post("/api/auth/login", json={"email": "a@example.com", "password": "x"})).status_code == 404
