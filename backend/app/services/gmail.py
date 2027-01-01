"""Gmail over OAuth 2.0. Reads job alerts and can create drafts. There is no code that sends mail."""
from __future__ import annotations

import base64
import hashlib
import html
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from urllib.parse import unquote, urlencode

import httpx
from bs4 import BeautifulSoup

from ..config import get_settings
from ..db import audit, get_db, now_iso
from ..errors import AppError
from ..providers import PROVIDERS, Posting, ProviderError
from ..providers.base import guess_mode
from ..schemas import Profile
from ..security import decrypt, encrypt
from .matching import company_key, dedupe_key
from .text import html_to_text, norm

READ = "https://www.googleapis.com/auth/gmail.readonly"
COMPOSE = "https://www.googleapis.com/auth/gmail.compose"
API = "https://gmail.googleapis.com/gmail/v1/users/me"
TOKEN_URL = "https://oauth2.googleapis.com/token"
transport: httpx.AsyncBaseTransport | None = None  # tests replace this


def _http() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=30, transport=transport)


def _require_config() -> None:
    if not get_settings().gmail_configured:
        raise AppError("Gmail needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY in backend/.env", "GMAIL_NOT_CONFIGURED", 409)


async def _row() -> dict | None:
    return await get_db().one("SELECT * FROM oauth_tokens WHERE provider='google'")


async def is_connected() -> bool:
    return get_settings().gmail_configured and bool(await _row())


async def status() -> dict:
    row = await _row()
    return {"configured": get_settings().gmail_configured, "connected": bool(row), "email": row["email"] if row else None, "can_draft": bool(row and COMPOSE in row["scopes"]), "redirect_uri": get_settings().google_redirect_uri}


async def auth_url(drafts: bool) -> str:
    """Read-only by default. Draft access is asked for only when the user turns it on."""
    _require_config()
    s = get_settings()
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    old = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat(timespec="seconds")
    await get_db().transaction([("DELETE FROM oauth_states WHERE created_at < ?", (old,)), ("INSERT INTO oauth_states VALUES (?,?,?)", (state, encrypt(verifier), now_iso()))])
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "client_id": s.google_client_id, "redirect_uri": s.google_redirect_uri, "response_type": "code", "scope": f"{READ} {COMPOSE}" if drafts else READ,
        "access_type": "offline", "prompt": "consent", "state": state, "code_challenge": challenge, "code_challenge_method": "S256"})


async def finish(code: str, state: str) -> None:
    _require_config()
    s, db = get_settings(), get_db()
    row = await db.one("DELETE FROM oauth_states WHERE state=? RETURNING verifier, created_at", (state,))
    if not row or datetime.fromisoformat(row["created_at"]) < datetime.now(timezone.utc) - timedelta(minutes=10):
        raise AppError("This sign-in link has expired. Start again from Integrations.", "BAD_STATE")
    async with _http() as http:
        resp = await http.post(TOKEN_URL, data={"code": code, "client_id": s.google_client_id, "client_secret": s.google_client_secret, "redirect_uri": s.google_redirect_uri, "grant_type": "authorization_code", "code_verifier": decrypt(row["verifier"])})
        if resp.status_code != 200:
            raise AppError("Google refused the sign-in. Check the client ID, secret and redirect address.", "GOOGLE_REFUSED", 502)
        tok = resp.json()
        if READ not in tok.get("scope", ""):
            raise AppError("Gmail read access wasn't granted. Tick it on Google's page and try again.", "SCOPE_MISSING")
        if "refresh_token" not in tok:
            raise AppError("Google didn't return a refresh token. Remove the app at myaccount.google.com/permissions and connect again.", "NO_REFRESH_TOKEN")
        me = await http.get(f"{API}/profile", headers={"Authorization": f"Bearer {tok['access_token']}"})
    email = me.json().get("emailAddress") if me.status_code == 200 else None
    await _store(tok, tok["refresh_token"], tok["scope"], email)
    await audit("gmail.connected", "gmail", "", {"scopes": tok["scope"].split()})


async def _store(tok: dict, refresh: str, scopes: str, email: str | None) -> None:
    expires = (datetime.now(timezone.utc) + timedelta(seconds=int(tok.get("expires_in", 3600)) - 90)).isoformat(timespec="seconds")
    secret = encrypt(json.dumps({"access_token": tok["access_token"], "refresh_token": refresh, "expires_at": expires}))
    await get_db().execute("INSERT INTO oauth_tokens(provider,email,scopes,secret,updated_at) VALUES ('google',?,?,?,?) ON CONFLICT(provider) DO UPDATE SET email=excluded.email, scopes=excluded.scopes, secret=excluded.secret, updated_at=excluded.updated_at",
                           (email, scopes, secret, now_iso()))


async def disconnect() -> None:
    row = await _row()
    if row:
        try:
            async with _http() as http:
                await http.post("https://oauth2.googleapis.com/revoke", data={"token": json.loads(decrypt(row["secret"]))["refresh_token"]})
        except (httpx.HTTPError, AppError):
            pass  # removed here either way
        await get_db().execute("DELETE FROM oauth_tokens WHERE provider='google'")
        await audit("gmail.disconnected", "gmail")


async def _access_token(http: httpx.AsyncClient) -> str:
    _require_config()
    row = await _row()
    if not row:
        raise AppError("Gmail isn't connected", "GMAIL_NOT_CONNECTED", 409)
    tok = json.loads(decrypt(row["secret"]))
    if datetime.fromisoformat(tok["expires_at"]) > datetime.now(timezone.utc):
        return tok["access_token"]
    s = get_settings()
    resp = await http.post(TOKEN_URL, data={"client_id": s.google_client_id, "client_secret": s.google_client_secret, "refresh_token": tok["refresh_token"], "grant_type": "refresh_token"})
    if resp.status_code != 200:
        raise AppError("Google no longer accepts this connection. Connect Gmail again in Integrations.", "GMAIL_RECONNECT", 409)
    new = resp.json()
    await _store(new, tok["refresh_token"], row["scopes"], row["email"])
    return new["access_token"]


async def _call(http: httpx.AsyncClient, method: str, path: str, **kw) -> dict:
    resp = await http.request(method, API + path, headers={"Authorization": f"Bearer {await _access_token(http)}"}, **kw)
    if resp.status_code == 403:
        raise AppError("Gmail refused. The Gmail API may be off in your Google project, or this permission wasn't granted.", "GMAIL_FORBIDDEN", 409)
    if resp.status_code >= 400:
        raise AppError(f"Gmail returned HTTP {resp.status_code}", "GMAIL_ERROR", 502)
    return resp.json()


async def _search(http, query: str, limit: int = 40) -> list[str]:
    data = await _call(http, "GET", "/messages", params={"q": query, "maxResults": limit})
    return [m["id"] for m in data.get("messages", [])]


def read_message(msg: dict) -> dict:
    headers = {h["name"].lower(): h["value"] for h in msg["payload"].get("headers", [])}
    bodies = {"text/plain": "", "text/html": ""}

    def walk(part):
        data = (part.get("body") or {}).get("data")
        if data and part.get("mimeType") in bodies:
            bodies[part["mimeType"]] += base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", "replace")
        for p in part.get("parts") or []:
            walk(p)

    walk(msg["payload"])
    at = datetime.fromtimestamp(int(msg.get("internalDate", 0)) / 1000, timezone.utc).isoformat(timespec="seconds")
    return {"id": msg["id"], "thread_id": msg.get("threadId"), "sender": headers.get("from", ""), "reply_to": headers.get("reply-to") or headers.get("from", ""), "subject": headers.get("subject", ""), "message_id": headers.get("message-id", ""), "snippet": html.unescape(msg.get("snippet", "")), "at": at, "text": bodies["text/plain"], "html": bodies["text/html"]}


LI_JOB = re.compile(r"https?://(?:[\w-]+\.)?linkedin\.com/(?:comm/)?jobs/view/(?:[\w%-]*?-)?(\d{6,})")
NK_JOB = re.compile(r"https?://(?:www\.)?naukri\.com/job-listings-([\w%-]+)", re.I)
CHROME = re.compile(r"(?i)^(?:view job|apply|easy apply|see all jobs|actively recruiting|promoted|be an early applicant|this company is|\d+ (?:school |company )?(?:alumni|connections?|applicants?)|fast growing|new|save|jobs? similar|top applicant|responses managed).*$")


def parse_linkedin(mail: dict) -> list[dict]:
    """Jobs in a LinkedIn alert. Entries without a clear title and company are skipped, not guessed."""
    found: dict[str, dict] = {}
    for block in re.split(r"\n\s*(?:-{5,}|_{5,})\s*\n|(?<=\d)\s*\n\s*\n", mail["text"]):
        link = LI_JOB.search(block)
        if not link:
            continue
        lines = [x.strip() for x in block[: link.start()].splitlines() if x.strip()]
        lines = [x for x in lines if not CHROME.match(x) and "http" not in x and not re.search(r"(?i)job alert|new jobs? (?:match|for)|your (?:search|preferences)", x)]
        if len(lines) >= 3:
            title, company, location = lines[-3:]
            found[link[1]] = {"id": link[1], "title": title, "company": company, "location": location}
    if not found and mail["html"]:
        soup = BeautifulSoup(mail["html"], "html.parser")
        for a in soup.find_all("a", href=True):
            m = LI_JOB.search(unquote(a["href"]))
            title = " ".join(a.get_text(" ").split())
            if not m or m[1] in found or not title or CHROME.match(title):
                continue
            box = a
            for _ in range(6):
                box = box.parent
                if box is None:
                    break
                lines = [x for x in html_to_text(str(box)).splitlines() if x and not CHROME.match(x)]
                detail = next((x for x in lines if "·" in x and title not in x), None)
                if detail:
                    company, _, location = (x.strip() for x in detail.partition("·"))
                    found[m[1]] = {"id": m[1], "title": title, "company": company, "location": location}
                    break
    return [{**j, "url": f"https://www.linkedin.com/jobs/view/{j['id']}/"} for j in found.values()]


def parse_naukri(mail: dict) -> list[dict]:
    """Naukri links carry title, company, city and years. The visible text around the link gives the exact names."""
    found: dict[str, dict] = {}
    soup = BeautifulSoup(mail["html"] or "<pre>" + html.escape(mail["text"]) + "</pre>", "html.parser")
    for a in soup.find_all("a", href=True):
        m = NK_JOB.search(unquote(a["href"]))
        title = " ".join(a.get_text(" ").split())
        if not m or not title or CHROME.match(title):
            continue
        slug = m[1].split("?")[0]
        jid = re.search(r"(\d{9,})$", slug)
        key = jid[1] if jid else slug
        if key in found:
            continue
        box, lines = a, []
        for _ in range(6):
            box = box.parent
            if box is None:
                break
            lines = [x.strip("- ") for x in html_to_text(str(box)).splitlines()]
            lines = [x for x in lines if x and x != title and not CHROME.match(x)]
            if len(lines) >= 2:
                break
        company = next((re.sub(r"\s*\(?\d\.\d\)?.*$", "", x) for x in lines if norm(x) and norm(re.sub(r"\s*\(?\d\.\d\)?.*$", "", x)).replace(" ", "-")[:12] in slug.lower()), None)
        if not company:
            continue
        exp = next((x for x in lines if re.search(r"(?i)\d+\s*(?:-|to)\s*\d+\s*(?:yrs?|years?)", x)), "")
        city = next((x for x in lines if x not in (company, exp) and guess_city(x)), "")
        found[key] = {"id": key, "title": title, "company": company, "location": city, "experience": exp, "url": f"https://www.naukri.com/job-listings-{slug}"}
    return list(found.values())


def guess_city(text: str) -> bool:
    from .matching import INDIA
    return bool(INDIA.search(text)) or text.lower() == "remote"


ALERTS = [("linkedin", "from:(jobalerts-noreply@linkedin.com OR jobs-noreply@linkedin.com OR jobs-listings@linkedin.com) newer_than:2d", parse_linkedin), ("naukri", "from:naukri.com newer_than:2d", parse_naukri)]


async def collect_alerts(progress, http: httpx.AsyncClient, profile: Profile) -> dict:
    """Read alert emails, then look for each job on the employer's own system."""
    found: list[tuple[str, dict, dict]] = []
    emails = 0
    async with _http() as mail_http:
        for source, query, parser in ALERTS:
            for mid in await _search(mail_http, query):
                mail = read_message(await _call(mail_http, "GET", f"/messages/{mid}", params={"format": "full"}))
                jobs = parser(mail)
                emails += 1
                found += [(source, mail, j) for j in jobs]
                await get_db().execute("INSERT INTO emails(id,kind,sender,subject,snippet,thread_id,received_at,jobs_found,processed_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET jobs_found=excluded.jobs_found, processed_at=excluded.processed_at",
                                       (mid, source, mail["sender"], mail["subject"], mail["snippet"], mail["thread_id"], mail["at"], len(jobs), now_iso()))
    await progress(f"Gmail: {emails} alert emails, {len(found)} jobs in them")
    catalogue = {company_key(c["name"]): c for c in await get_db().execute("SELECT name, provider, slug FROM companies")}
    boards: dict[str, list[Posting]] = {}
    postings, seen = [], set()
    for source, mail, j in found:
        key = dedupe_key(j["company"], j["title"])
        if key in seen:
            continue
        seen.add(key)
        direct, company = None, catalogue.get(company_key(j["company"]))
        if company:
            provider = PROVIDERS[company["provider"]](http)
            try:
                if company["slug"] not in boards:
                    boards[company["slug"]] = await provider.list_jobs(company["name"], company["slug"])
                direct = next((p for p in boards[company["slug"]] if norm(p.title) == norm(j["title"])), None)
                if direct and not direct.description:
                    direct = await provider.load_detail(direct)
            except ProviderError:
                direct = None
        mode = guess_mode(j["location"])
        # The alert's date is when the email came, not when the job was posted, so posted_at stays empty.
        postings.append(direct or Posting(source, j["company"], "", j["id"], j["title"], re.sub(r"\s*\((?:remote|hybrid|on-?site)\)", "", j["location"], flags=re.I), remote=mode == "remote", work_mode=mode, url=j["url"], description=""))
    return {"emails": emails, "jobs": len(postings), "direct": sum(bool(p.apply_url) for p in postings), "note": "", "postings": postings}


RECRUITER = "newer_than:14d -category:promotions -from:(noreply OR no-reply OR jobalerts-noreply) (recruiter OR \"talent acquisition\" OR interview OR shortlisted OR \"your application\" OR \"your profile\" OR \"job opportunity\")"
ASKS = re.compile(r"(?i)\?|please (?:share|confirm|send|let|reply|revert|provide)|kindly|let (?:me|us) know|available|your (?:notice|availability|ctc|updated resume)|schedule|revert")
WORK = re.compile(r"(?i)recruit|talent|hiring|interview|shortlist|application|opportunit|position|role|candidat|resume|\bcv\b|\bhr\b")


async def find_recruiters() -> list[dict]:
    out = []
    async with _http() as http:
        for mid in await _search(http, RECRUITER, 25):
            m = read_message(await _call(http, "GET", f"/messages/{mid}", params={"format": "metadata", "metadataHeaders": ["From", "Reply-To", "Subject", "Message-ID"]}))
            text = m["subject"] + " " + m["snippet"]
            if not WORK.search(text):
                continue
            await get_db().execute("INSERT INTO emails(id,kind,sender,subject,snippet,thread_id,received_at,processed_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING", (mid, "recruiter", m["sender"], m["subject"], m["snippet"], m["thread_id"], m["at"], now_iso()))
            out.append({k: m[k] for k in ("id", "sender", "subject", "snippet", "at")} | {"asks_for_reply": bool(ASKS.search(text))})
    return out


def recruiter_reply(profile: Profile, mail: dict) -> str:
    """Answers only what the email asks about, and only from the profile."""
    from .answers import generate
    a = generate(profile)
    who = re.match(r'\s*"?([A-Za-z]+)', mail["sender"])
    ask = (mail["subject"] + " " + mail["snippet"]).lower()
    lines = [f"Hi {who[1]}," if who and "@" not in mail["sender"].split("<")[0] else "Hello,", "", "Thank you for getting in touch. I'm interested and would like to know more."]
    for word, key, label in (("notice", "notice", "Notice period"), ("current ctc", "current_ctc", "Current CTC"), ("expected", "expected_ctc", "Expected CTC"), ("relocat", "relocation", "Relocation"), ("join", "joining", "Earliest joining")):
        if word in ask:
            lines.append(f"{label}: {a[key]['answer'] or '[NEEDS YOU]'}")
    if re.search(r"availab|schedule|interview|call", ask):
        lines.append("I'm available at: [NEEDS YOU: add your times]")
    return "\n".join([*lines, "", "Regards,", profile.personal.name, profile.personal.phone]).strip()


async def create_draft(draft: dict) -> str:
    """Saves to the user's Drafts folder. Sending is something only the user does, in Gmail."""
    row = await _row()
    if not row or COMPOSE not in row["scopes"]:
        raise AppError("Gmail is connected for reading only. Turn on drafts in Integrations.", "DRAFT_SCOPE_MISSING", 409)
    msg = EmailMessage()
    clean = lambda s: re.sub(r"[\r\n]+", " ", s)
    if draft["recipient"]:
        msg["To"] = clean(draft["recipient"])
    msg["Subject"] = clean(draft["subject"])
    msg.set_content(draft["body"])
    body: dict = {"message": {"raw": base64.urlsafe_b64encode(msg.as_bytes()).decode()}}
    if draft.get("email_id"):
        src = await get_db().one("SELECT thread_id FROM emails WHERE id=?", (draft["email_id"],))
        if src and src["thread_id"]:
            body["message"]["threadId"] = src["thread_id"]
    async with _http() as http:
        return (await _call(http, "POST", "/drafts", json=body))["id"]
