import httpx
from app.main import app
from app.services import phone


def visitor(**headers):
    return httpx.AsyncClient(transport=httpx.ASGITransport(app, client=("192.168.1.9", 5000)), base_url="http://192.168.1.5:8000", headers=headers)


async def test_only_the_paired_phone_gets_in(api):
    async with visitor() as c:
        assert (await c.get("/api/profile")).json()["code"] == "LOCAL_ONLY"
    made = (await api.post("/api/phone")).json()
    size = len(made["qr"])
    assert size >= 21 and all(len(row) == size and set(row) <= {"0", "1"} for row in made["qr"])
    assert "code" not in (await api.get("/api/phone")).json()

    async with visitor(**{"X-Access-Token": "wrong"}) as c:
        assert (await c.get("/api/profile")).status_code == 401
    async with visitor(**{"X-Access-Token": made["code"]}) as c:
        assert (await c.get("/api/session")).status_code == 200
        assert (await c.post("/api/stop")).json()["code"] == "MISSING_HEADER"
        # A phone can't hand out access, even to itself.
        assert (await c.post("/api/phone", headers={"X-JobHunt": "1"})).status_code == 401

        again = (await api.post("/api/phone")).json()
        assert (await c.get("/api/session")).status_code == 401
    async with visitor(**{"X-Access-Token": again["code"]}) as c:
        assert (await c.get("/api/session")).status_code == 200
        await api.delete("/api/phone")
        assert (await c.get("/api/session")).status_code == 403


async def test_the_code_is_not_stored(api, db):
    made = (await api.post("/api/phone")).json()
    assert made["code"] not in str([dict(r) for r in await db.execute("SELECT * FROM settings")]) + str([dict(r) for r in await db.execute("SELECT * FROM audit_log")])


async def test_a_phone_works_beside_an_access_token(api, settings):
    made = (await api.post("/api/phone")).json()
    settings(app_access_token="owner")
    async with visitor(**{"X-Access-Token": made["code"]}) as c:
        assert (await c.get("/api/session")).status_code == 200
    assert (await api.get("/api/session")).status_code == 401
    assert (await api.get("/api/health")).status_code == 200


async def test_the_backend_prints_the_same_code_until_it_is_replaced(api, monkeypatch, capsys):
    async def up(*_):
        return True
    monkeypatch.setattr(phone, "_listening", up)
    monkeypatch.setattr(phone, "network_address", lambda: "192.168.1.5")
    monkeypatch.setattr(phone.sys, "argv", ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8123"])

    async def start():
        phone.forget_cache()
        await phone.announce()
        out = capsys.readouterr().out
        assert "192.168.1.5:8123" in out
        return out.split("Code:")[1].split()[0]
    code = await start()
    assert len(code) == 9 and await start() == code
    for typed in (code, code.replace("-", ""), code.upper(), f" {code.replace('-', ' ')} "):
        async with visitor(**{"X-Access-Token": typed}) as c:
            assert (await c.get("/api/session")).status_code == 200
    async with visitor(**{"X-Access-Token": "-"}) as c:
        assert (await c.get("/api/session")).status_code == 401
    made = (await api.post("/api/phone")).json()["code"]
    assert made != code and await start() == made
    await api.delete("/api/phone")
    assert await start() not in (code, made)


async def test_nothing_is_printed_when_uvicorn_is_not_running_it(api, capsys):
    await phone.announce()
    assert capsys.readouterr().out == "" and not await phone.paired()
