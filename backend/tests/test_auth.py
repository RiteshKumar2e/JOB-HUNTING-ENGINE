"""Registering, signing in, and what stays closed without it."""
from app.services import auth

from .conftest import visitor

OWNER = {"name": "Asha Rao", "email": "asha@example.com", "password": "correct horse 1"}


async def test_everything_private_needs_a_session(db):
    async with visitor() as c:
        for path in ("/api/dashboard", "/api/jobs", "/api/profile", "/api/settings/database", "/api/docs", "/api/openapi.json"):
            r = await c.get(path)
            assert r.status_code == 401 and r.json()["code"] == "SIGN_IN", path
        assert (await c.get("/api/health")).status_code == 200
        assert (await c.get("/api/auth/state")).json() == {"registered": False, "signed_in": False, "setup_key_required": False, "name": None, "email": None}
        c.cookies.set(auth.COOKIE, "made-up")
        assert (await c.get("/api/dashboard")).status_code == 401


async def test_register_sign_out_and_in(db):
    async with visitor() as c:
        r = await c.post("/api/auth/register", json=OWNER)
        assert r.status_code == 201
        cookie = r.headers["set-cookie"].lower()
        assert "httponly" in cookie and "samesite=lax" in cookie
        assert (await c.get("/api/dashboard")).status_code == 200
        assert (await c.get("/api/auth/state")).json()["name"] == "Asha Rao"
        old = c.cookies[auth.COOKIE]
        await c.post("/api/auth/logout")
        c.cookies.set(auth.COOKIE, old)
        assert (await c.get("/api/dashboard")).status_code == 401  # ended on the server, not only in the browser
        c.cookies.clear()
        assert (await c.post("/api/auth/login", json={"email": "ASHA@example.com", "password": OWNER["password"]})).status_code == 200
        assert (await c.get("/api/dashboard")).status_code == 200
    stored = str(await db.execute("SELECT * FROM account")) + str(await db.execute("SELECT * FROM sessions"))
    assert OWNER["password"] not in stored and c.cookies[auth.COOKIE] not in stored


async def test_only_one_account(db):
    async with visitor() as c, visitor() as other:
        await c.post("/api/auth/register", json=OWNER)
        r = await other.post("/api/auth/register", json={**OWNER, "email": "else@example.com"})
        assert r.status_code == 409 and r.json()["code"] == "ACCOUNT_EXISTS"
        assert (await other.get("/api/dashboard")).status_code == 401
        state = (await other.get("/api/auth/state")).json()
        assert state["registered"] and state["email"] is None  # a visitor doesn't learn whose it is


async def test_bad_registrations(db, settings):
    async with visitor() as c:
        for change in ({"password": "short"}, {"email": "no-at-sign"}, {"email": "a@b"}, {"name": ""}):
            assert (await c.post("/api/auth/register", json={**OWNER, **change})).status_code == 422, change
        assert (await c.post("/api/auth/register", json={**OWNER, "website": "http://spam"})).json()["code"] == "SPAM"
        settings(app_access_token="set-me-up")
        assert (await c.post("/api/auth/register", json=OWNER)).json()["code"] == "SETUP_KEY"
        assert (await c.post("/api/auth/register", json={**OWNER, "setup_key": "set-me-up"})).status_code == 201


async def test_wrong_passwords_are_slowed_down(db):
    async with visitor() as c:
        await c.post("/api/auth/register", json=OWNER)
        await c.post("/api/auth/logout")
        for email in (OWNER["email"], "else@example.com", OWNER["email"], OWNER["email"], OWNER["email"]):
            r = await c.post("/api/auth/login", json={"email": email, "password": "wrong"})
            assert r.status_code == 401 and r.json()["message"] == "That email and password don't match."
        assert (await c.post("/api/auth/login", json={"email": OWNER["email"], "password": OWNER["password"]})).status_code == 429


async def test_changing_the_password_signs_others_out(db):
    async with visitor() as c, visitor() as other:
        await c.post("/api/auth/register", json=OWNER)
        await other.post("/api/auth/login", json={"email": OWNER["email"], "password": OWNER["password"]})
        assert (await c.post("/api/auth/password", json={"current": "wrong", "new": "a longer secret"})).status_code == 403
        assert (await c.post("/api/auth/password", json={"current": OWNER["password"], "new": "a longer secret"})).status_code == 200
        assert (await c.get("/api/dashboard")).status_code == 200
        assert (await other.get("/api/dashboard")).status_code == 401


async def test_https_only_when_asked(db, settings):
    settings(enforce_https=True)
    async with visitor() as c:
        r = await c.get("/api/health")
        assert r.status_code == 308 and r.headers["location"].startswith("https://")
        r = await c.post("/api/auth/register", json=OWNER, headers={"X-Forwarded-Proto": "https"})
        assert "secure" in r.headers["set-cookie"].lower() and r.headers["strict-transport-security"]
