import httpx
from app.main import app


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
