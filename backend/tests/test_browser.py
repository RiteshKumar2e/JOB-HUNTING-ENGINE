"""Real Chrome, local pages only. Nothing here touches an employer's site."""
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app.errors import AppError
from app.services.automation import BrowserWorker, card_token, check_url

pytestmark = [pytest.mark.browser, pytest.mark.xdist_group("browser")]

FORM = """<title>ML Engineer at Acme</title><h1>ML Engineer</h1><p>Acme, Pune</p>
<form method=post action=/done enctype=multipart/form-data>
<label for=resume>Resume *</label><input type=file id=resume name=resume onchange="document.getElementById('first_name').value='WRONG'">
<label for=first_name>First Name *</label><input id=first_name name=first_name required>
<label for=email>Email *</label><input id=email name=email type=email required>
<label for=np>Notice period</label><select id=np name=np><option value="">Pick</option><option value=1>Immediate</option><option value=2>30 days</option></select>
<fieldset><legend>Willing to relocate? *</legend><label><input type=radio name=rel value=1>Yes</label><label><input type=radio name=rel value=0>No</label></fieldset>
<label for=why>Why this role?</label><textarea id=why name=why></textarea>
<label><input type=checkbox id=ok name=ok required>I agree to the privacy policy</label>
<button type=submit>Submit application</button></form>"""
PAGES = {"/form": FORM, "/unclear": FORM.replace("/done", "/nothing"), "/nothing": "<p>Hmm</p>", "/login": "<h1>ML Engineer</h1>Acme <input type=password name=p>", "/other": FORM.replace("ML Engineer", "Chef"),
         "/closed": "<h1>ML Engineer at Acme</h1><p>This job is no longer available.</p>", "/fee": FORM.replace("<form", "<p>Pay a registration fee of Rs. 500 first</p><form"),
         "/steps": """<h1>ML Engineer</h1>Acme Pune<div id=a><label for=email>Email *</label><input id=email name=email><button type=button onclick="a.remove();b.hidden=false">Next</button></div>
                      <div id=b hidden><label for=why>Why this role?</label><textarea id=why name=why></textarea><button type=button>Submit</button></div>"""}
POSTS = []
FIELDS = [{"name": n, "label": l, "type": t, "value": v, "status": s, "required": True} for n, l, t, v, s in [
    ("resume", "Resume", "file", "[resume]", "READY"), ("first_name", "First Name", "text", "Asha", "READY"), ("email", "Email", "text", "asha@example.com", "READY"), ("np", "Notice period", "select", "Immediate", "READY"),
    ("", "Willing to relocate?", "select", "Yes", "READY"), ("why", "Why this role?", "textarea", "Because.", "READY"), ("ok", "I agree to the privacy policy", "checkbox", "", "LEFT FOR YOU")]]


class Handler(BaseHTTPRequestHandler):
    def _send(self, body, code=200):
        self.send_response(code)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(body.encode())

    def do_GET(self):
        self._send(PAGES.get(self.path, "gone"), 200 if self.path in PAGES else 404)

    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        POSTS.append(self.path)
        self._send("<h1>Thank you for applying to Acme.</h1>" if self.path == "/done" else PAGES[self.path])

    def log_message(self, *_):
        pass


@pytest.fixture(scope="module")
def site():
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


@pytest.fixture(scope="module")
def chrome():
    worker = BrowserWorker()
    worker.settle_polls, worker.confirm_polls = 5, 6  # local pages answer at once
    return worker


@pytest.fixture(autouse=True)
def quiet(settings):
    POSTS.clear()
    settings(browser_headless=True)


async def start(chrome, site, path, app_id):
    job = {"company": "Acme", "company_slug": "", "title": "ML Engineer", "location": "Pune", "apply_url": site + path}
    return await chrome.fill(app_id, job, FIELDS, ("Asha_Resume.pdf", b"%PDF-1.4"))


async def tick(chrome, app_id):
    """What the user does in the window."""
    async def go():
        await chrome.sessions[0, app_id].page.check("#ok")
    await chrome.call(go())


async def test_fill_stops_before_submit_then_submits_once_after_approval(chrome, site):
    card = await start(chrome, site, "/form", 1)
    rows = {r["label"]: r for r in card["rows"]}
    assert rows["First Name"]["value"] == "Asha"  # corrected after the upload overwrote it
    assert (rows["Resume"]["value"], rows["Email"]["value"], rows["Notice period"]["value"], rows["Willing to relocate?"]["value"]) == ("Asha_Resume.pdf", "asha@example.com", "Immediate", "Yes")
    assert rows["I agree to the privacy policy"]["value"] == "" and rows["I agree to the privacy policy"]["left_for_you"]
    assert card["submit_button"] == "Submit application" and POSTS == []
    old = card_token(1, 7, card)
    await tick(chrome, 1)
    assert (await chrome.submit(1, old, 7))["outcome"] == "CHANGED" and POSTS == []
    done = await chrome.submit(1, card_token(1, 7, await chrome.snapshot(1)), 7)
    assert done["outcome"] == "CONFIRMED" and "Thank you for applying to Acme" in done["confirmation"] and POSTS == ["/done"]


async def test_no_confirmation_is_unclear(chrome, site):
    await start(chrome, site, "/unclear", 2)
    await tick(chrome, 2)
    assert (await chrome.submit(2, card_token(2, 7, await chrome.snapshot(2)), 7))["outcome"] == "UNCLEAR"


@pytest.mark.parametrize("app_id,path,code", [(11, "/login", "PAUSED"), (12, "/other", "WRONG_PAGE"), (13, "/closed", "JOB_CLOSED"), (14, "/missing", "JOB_CLOSED"), (15, "/fee", "SCAM_RISK")])
async def test_stops_when_something_is_wrong(chrome, site, app_id, path, code):
    with pytest.raises(AppError) as e:
        await start(chrome, site, path, app_id)
    assert e.value.code == code and POSTS == []
    assert chrome.is_open(app_id) == (code == "PAUSED")  # the window stays only when the user has something to do in it


async def test_multi_page_form_stops_at_submit(chrome, site):
    card = await start(chrome, site, "/steps", 4)
    assert card["submit_button"] == "Submit" and [r["value"] for r in card["rows"]] == ["Because."]


async def test_inspect_lists_questions(chrome, site):
    fields = await chrome.inspect(site + "/form")
    assert [f["type"] for f in fields] == ["file", "text", "text", "select", "radio", "textarea", "checkbox"] and fields[4]["options"] == ["Yes", "No"]


def test_linkedin_and_naukri_are_never_opened():
    for url in ("https://www.linkedin.com/jobs/view/1", "https://naukri.com/x", "https://in.linkedin.com/x"):
        with pytest.raises(AppError) as e:
            check_url(url)
        assert e.value.code == "BY_HAND_ONLY"
