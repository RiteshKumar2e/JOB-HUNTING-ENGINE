import base64
import json
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from cryptography.fernet import Fernet

from app.services import gmail

LINKEDIN = """Your job alert for machine learning engineer
30+ new jobs match your preferences.

Machine Learning Engineer
Acme Vision
Pune, Maharashtra, India
View job: https://www.linkedin.com/comm/jobs/view/4012345678/?trackingId=abc

---------------------------------------------------------

AI Engineer
Groww
Bengaluru (Hybrid)
Actively recruiting
View job: https://www.linkedin.com/comm/jobs/view/4099999999/?trackingId=def
"""
NAUKRI = """<table><tr><td><a href="https://www.naukri.com/job-listings-backend-developer-zed-labs-pune-0-to-2-years-010127000123?src=jobalert">Backend Developer</a></td></tr>
<tr><td>Zed Labs</td></tr><tr><td>0-2 Yrs</td></tr><tr><td>Pune</td></tr></table>"""


def test_linkedin_alert_text_and_html():
    jobs = gmail.parse_linkedin({"text": LINKEDIN, "html": ""})
    assert [(j["title"], j["company"], j["location"]) for j in jobs] == [("Machine Learning Engineer", "Acme Vision", "Pune, Maharashtra, India"), ("AI Engineer", "Groww", "Bengaluru (Hybrid)")]
    page = '<table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4012345678/?x=1">ML Engineer</a><p>Acme · Pune, India (Remote)</p></td></tr></table>'
    assert gmail.parse_linkedin({"text": "", "html": page})[0]["company"] == "Acme"
    assert gmail.parse_linkedin({"text": "https://www.linkedin.com/jobs/view/4012345678", "html": ""}) == []


def test_naukri_alert():
    j = gmail.parse_naukri({"html": NAUKRI, "text": ""})
    assert len(j) == 1 and (j[0]["title"], j[0]["company"], j[0]["location"]) == ("Backend Developer", "Zed Labs", "Pune")


class Google:
    def __init__(self):
        self.calls, self.drafts, self.refresh_ok = [], [], True

    def __call__(self, r):
        self.calls.append((r.method, r.url.path))
        if r.url.host == "oauth2.googleapis.com":
            body = parse_qs(r.content.decode())
            if body.get("grant_type") == ["refresh_token"] and not self.refresh_ok:
                return httpx.Response(400)
            return httpx.Response(200, json={"access_token": "ACCESS-1", "refresh_token": "REFRESH-1", "expires_in": 3600, "scope": self.scope})
        if r.url.path.endswith("/profile"):
            return httpx.Response(200, json={"emailAddress": "asha@example.com"})
        if r.url.path.endswith("/drafts"):
            self.drafts.append(json.loads(r.content))
            return httpx.Response(200, json={"id": "d1"})
        if r.url.path.endswith("/messages"):
            return httpx.Response(200, json={"messages": [{"id": "m1"}] if "linkedin" in r.url.params["q"] else []})
        b64 = base64.urlsafe_b64encode(LINKEDIN.encode()).decode().rstrip("=")
        return httpx.Response(200, json={"id": "m1", "threadId": "t1", "internalDate": "1798700000000", "snippet": "x", "payload": {"mimeType": "text/plain", "headers": [{"name": "From", "value": "LinkedIn <jobalerts-noreply@linkedin.com>"}, {"name": "Subject", "value": "Alert"}], "body": {"data": b64}}})


@pytest.fixture
async def google(api, settings, monkeypatch):
    settings(google_client_id="id", google_client_secret="sec", token_encryption_key=Fernet.generate_key().decode())
    g = Google()
    g.scope = gmail.READ
    monkeypatch.setattr(gmail, "transport", httpx.MockTransport(g))
    return g


async def connect(api, drafts=False):
    url = (await api.post(f"/api/gmail/connect?drafts={str(drafts).lower()}")).json()["url"]
    q = parse_qs(urlparse(url).query)
    r = await api.get(f"/api/gmail/callback?code=c&state={q['state'][0]}")
    return q, r


async def test_oauth_stores_encrypted_tokens_and_checks_state(api, db, google):
    q, r = await connect(api)
    assert q["scope"] == [gmail.READ] and q["code_challenge_method"] == ["S256"] and r.headers["location"].endswith("gmail=connected")
    raw = (await db.one("SELECT secret FROM oauth_tokens"))["secret"]
    status = (await api.get("/api/gmail/status")).text
    assert "ACCESS-1" not in raw + status and "REFRESH-1" not in raw + status and "asha@example.com" in status
    for state in (q["state"][0], "forged"):  # used once, and never accepted if unknown
        assert (await api.get(f"/api/gmail/callback?code=c&state={state}")).headers["location"].endswith("gmail=BAD_STATE")


async def test_alerts_become_by_hand_jobs_without_invented_dates(api, db, google, ready):
    await connect(api)

    async def quiet(*_):
        pass
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"jobs": []}))) as http:
        out = await gmail.collect_alerts(quiet, http, ready)
    assert out["emails"] == 1 and len(out["postings"]) == 2
    p = out["postings"][0]
    assert p.posted_at is None and p.apply_url == "" and p.source == "linkedin"


async def test_drafts_need_permission_and_nothing_sends(api, db, google, ready):
    await connect(api)
    await db.execute("INSERT INTO emails(id,kind,sender,subject,snippet,thread_id,processed_at) VALUES ('r1','recruiter','Neha <neha@zed.in>','Role at Zed','What is your notice period and expected CTC?','t9','x')")
    d = (await api.post("/api/gmail/emails/r1/draft")).json()
    assert "Hi Neha," in d["body"] and "10 LPA" in d["body"] and d["recipient"] == "Neha <neha@zed.in>"
    assert (await api.post(f"/api/drafts/{d['id']}/to-gmail")).json()["code"] == "DRAFT_SCOPE_MISSING"
    google.scope = f"{gmail.READ} {gmail.COMPOSE}"
    await connect(api, drafts=True)
    assert (await api.post(f"/api/drafts/{d['id']}/to-gmail")).json()["gmail_draft_id"] == "d1"
    assert google.drafts[0]["message"]["threadId"] == "t9" and not any("send" in path for _, path in google.calls)


async def test_expired_connection_asks_to_reconnect(api, db, google):
    await connect(api)
    from app.security import decrypt, encrypt
    tok = json.loads(decrypt((await db.one("SELECT secret FROM oauth_tokens"))["secret"]))
    await db.execute("UPDATE oauth_tokens SET secret=?", (encrypt(json.dumps({**tok, "expires_at": "2020-01-01T00:00:00+00:00"})),))
    google.refresh_ok = False
    assert (await api.post("/api/gmail/recruiters")).json()["code"] == "GMAIL_RECONNECT"


async def test_not_configured_is_clear(api):
    assert (await api.post("/api/gmail/connect")).json()["code"] == "GMAIL_NOT_CONFIGURED"
