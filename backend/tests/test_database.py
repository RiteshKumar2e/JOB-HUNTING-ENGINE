import pytest

from app.config import get_settings
from app.db import Database, DatabaseError, get_setting, set_setting
from app.services import profile as profiles


async def test_types_survive_a_round_trip(db):
    row = await db.one("SELECT ? AS a, ? AS b, ? AS c, ? AS d, ? AS e, ? AS f", (1, 2.5, "नमस्ते", None, b"\x00\xff\x10", True))
    assert row == {"a": 1, "b": 2.5, "c": "नमस्ते", "d": None, "e": b"\x00\xff\x10", "f": 1}


async def test_transaction_rolls_back_as_a_whole(db):
    with pytest.raises(DatabaseError):
        await db.transaction([("INSERT INTO settings VALUES ('x','1')", ()), ("INSERT INTO settings VALUES ('x','2')", ())])
    assert await get_setting("x") is None
    await set_setting("y", {"ok": True})  # the connection is still usable
    assert await get_setting("y") == {"ok": True}


async def test_migrations_and_seed_run_once(db):
    assert await db.migrate() == []
    await profiles.seed()
    assert (await db.one("SELECT COUNT(*) AS n FROM companies"))["n"] == 91
    p, confirmed = await profiles.load_profile()
    assert p.personal.name == "Ritesh Kumar" and confirmed is None


async def test_no_silent_fallback_when_unconfigured():
    with pytest.raises(DatabaseError) as e:
        await Database("").execute("SELECT 1")
    assert e.value.code == "DATABASE_NOT_CONFIGURED"
    with pytest.raises(ValueError):
        Database("file:local.db")


async def test_bad_token_is_reported(db):
    if not db.fake:
        pytest.skip("needs the test double")
    db.fake.fail_with = 401
    with pytest.raises(DatabaseError) as e:
        await db.execute("SELECT 1")
    assert e.value.code == "DATABASE_AUTH"


async def test_api_access_rules(api, settings):
    assert (await api.get("/api/profile")).status_code == 200
    assert (await api.get("/api/profile", headers={"Host": "evil.example"})).status_code == 403
    assert (await api.post("/api/stop", headers={"X-JobHunt": ""})).status_code == 403
    settings(app_access_token="s3cret")
    assert (await api.get("/api/profile")).status_code == 200
    api.cookies.clear()
    assert (await api.get("/api/profile")).status_code == 401
    assert (await api.get("/api/profile", headers={"X-Access-Token": "s3cret"})).status_code == 200
    assert (await api.get("/api/health")).status_code == 200
    assert get_settings().app_access_token == "s3cret"
