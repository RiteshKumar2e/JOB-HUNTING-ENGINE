import json

import httpx
import pytest

from app.providers import PROVIDERS, Posting, ProviderError, http_client
from app.providers.base import to_utc
from app.services import discovery
from app.services.jobs import merge_postings
from app.services.matching import dedupe_key, eligible_from_india, title_matches
from app.services.tasks import Progress

GH = {"jobs": [{"id": 1, "title": "Machine Learning Engineer", "absolute_url": "https://acme.com/careers?gh_jid=1", "location": {"name": "Bengaluru, India"}, "first_published": "2026-12-30T04:00:00-05:00"}]}
LEVER = [{"id": "abc", "text": "Backend Engineer", "categories": {"location": "Pune", "allLocations": ["Pune", "Mumbai"]}, "country": "IN", "workplaceType": "onsite", "createdAt": 1795675777902, "descriptionPlain": "Intro",
          "lists": [{"text": "Requirements", "content": "<li>Python</li><li>SQL</li>"}], "hostedUrl": "https://jobs.lever.co/x/abc", "applyUrl": "https://jobs.lever.co/x/abc/apply"}]
ASHBY = {"jobs": [{"id": "u1", "title": "AI Engineer", "location": "Remote", "isRemote": True, "publishedAt": "2026-12-14T16:15:23.019+00:00", "jobUrl": "https://jobs.ashbyhq.com/x/u1", "applyUrl": "https://jobs.ashbyhq.com/x/u1/application", "descriptionHtml": "<p>Hi</p><ul><li>RAG</li></ul>"},
                  {"id": "u2", "title": "Hidden", "isListed": False}]}


def serve(routes, hits=None):
    def handler(request):
        if hits is not None:
            hits.append(str(request.url))
        for part, body in routes:
            if part in str(request.url):
                return httpx.Response(body) if isinstance(body, int) else httpx.Response(200, json=body)
        return httpx.Response(404)
    return httpx.MockTransport(handler)


async def listing(name, routes, slug="x"):
    async with http_client(serve(routes)) as http:
        return await PROVIDERS[name](http).list_jobs("Acme", slug)


async def test_greenhouse_list_and_detail():
    detail = {**GH["jobs"][0], "content": "&lt;p&gt;Use &amp;amp; build&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Python&lt;/li&gt;&lt;/ul&gt;"}
    async with http_client(serve([("/jobs/1", detail), ("/jobs", GH)])) as http:
        p = PROVIDERS["greenhouse"](http)
        job = (await p.list_jobs("Acme", "acme"))[0]
        await p.load_detail(job)
    assert job.posted_at == "2026-12-30T09:00:00+00:00"
    assert job.apply_url == "https://boards.greenhouse.io/embed/job_app?for=acme&token=1"
    assert job.description == "Use & build\n- Python"


async def test_greenhouse_questions_mark_diversity():
    body = {"questions": [{"label": "First Name", "required": True, "fields": [{"name": "first_name", "type": "input_text", "values": []}]}, {"label": "Resume", "required": True, "fields": [{"name": "resume", "type": "input_file"}, {"name": "resume_text", "type": "textarea"}]}],
            "demographic_questions": {"questions": [{"id": 5, "label": "Your background", "required": False, "answer_options": [{"label": "A"}]}]}}
    async with http_client(serve([("questions=true", body)])) as http:
        q = await PROVIDERS["greenhouse"](http).questions("acme", "1")
    assert [(x["name"], x["type"]) for x in q] == [("first_name", "text"), ("resume", "file"), ("5", "select")]
    assert q[2]["section"] == "diversity"


async def test_lever_ashby_smartrecruiters():
    lever = (await listing("lever", [("lever", LEVER)]))[0]
    assert lever.location == "Pune, Mumbai" and lever.work_mode == "office" and "- Python" in lever.description and lever.posted_at.startswith("2026-11-2")
    ashby = await listing("ashby", [("ashby", ASHBY)])
    assert len(ashby) == 1 and ashby[0].remote and "- RAG" in ashby[0].description
    pages = [{"totalFound": 2, "content": [{"id": str(i), "name": f"Job {i}", "releasedDate": "2026-12-23T09:02:34.025Z", "location": {"city": "Pune", "country": "in"}}]} for i in range(2)]
    async with http_client(httpx.MockTransport(lambda r: httpx.Response(200, json=pages[int(r.url.params["offset"])]))) as http:
        sr = await PROVIDERS["smartrecruiters"](http).list_jobs("Acme", "Acme")
    assert [j.external_id for j in sr] == ["0", "1"] and sr[0].location == "Pune, India"


async def test_missing_board_is_an_error_not_an_empty_list():
    with pytest.raises(ProviderError, match="404"):
        await listing("lever", [])


def test_unreadable_date_stays_unknown():
    from app.providers.base import to_utc
    assert to_utc("soon") is None and to_utc(None) is None


@pytest.mark.parametrize("raw", ["2026-10-08T10:17:58.408Z", "2026-10-08T10:17:58.4+00:00", "2026-10-08T15:47:58.408123+05:30", "2026-10-08T10:17:58Z", 1791454678408])
def test_every_date_style_the_boards_use_is_read(raw):
    assert to_utc(raw) == "2026-10-08T10:17:58+00:00"


def test_titles_places_and_duplicates():
    assert title_matches("Senior ML Engineer II", ["Machine Learning Engineer"]) == "Machine Learning Engineer"
    assert title_matches("SDE 2 - Backend", ["Backend Developer"]) == "Backend Developer"
    assert title_matches("Java Developer", ["Python Developer"]) is None
    assert eligible_from_india("Bengaluru", "", False) and eligible_from_india("Remote", "", True)
    assert not eligible_from_india("Remote - US", "", True) and not eligible_from_india("London", "GB", False) and not eligible_from_india("Remote", "United States", True)
    assert dedupe_key("Razorpay Software Private Limited", "ML  Engineer") == dedupe_key("Razorpay", "ML Engineer")
    a = Posting("linkedin", "Acme", "", "9", "ML Engineer", "Pune", url="https://linkedin.com/x")
    b = Posting("greenhouse", "Acme", "acme", "1", "ML Engineer", "Bengaluru", apply_url="https://boards.greenhouse.io/x", posted_at="2026-12-30T00:00:00+00:00")
    merged = merge_postings([a, b])
    assert len(merged) == 1 and merged[0].source == "greenhouse" and merged[0].location == "Bengaluru; Pune"


async def run(db, routes, hits=None):
    task = (await db.execute("INSERT INTO tasks(command,status,started_at) VALUES ('RUN','RUNNING','x')")).last_id
    return await discovery.run_search(Progress(task), transport=serve(routes, hits))


async def test_search_filters_saves_and_does_not_duplicate(db, ready):
    await db.execute("DELETE FROM companies WHERE slug NOT IN ('groww','cred','atlan')")
    fresh = GH["jobs"][0]
    jobs = [fresh, {**fresh, "id": 2, "title": "Office Manager"}, {**fresh, "id": 3, "title": "ML Engineer", "location": {"name": "London"}}, {**fresh, "id": 4, "title": "ML Engineer, Search", "first_published": "2026-01-01T00:00:00Z"}]
    desc = {**fresh, "content": "<p>Requirements:</p><ul><li>0-2 years of experience</li><li>Python, PyTorch, Kubernetes</li></ul>"}
    hits = []
    routes = [("greenhouse.io/v1/boards/groww/jobs/", desc), ("boards/groww/jobs", {"jobs": jobs}), ("postings/cred", 500)]
    import app.providers.base as base
    base.asyncio.sleep, keep = (lambda *_: keep(0)), base.asyncio.sleep
    try:
        out = await run(db, routes, hits)
        again = await run(db, routes)
    finally:
        base.asyncio.sleep = keep
    assert out["matches"] == 1 and out["new"] == 1 and out["dropped_old"] == 1 and again["new"] == 0
    assert {f["company"] for f in out["failed"]} == {"CRED", "Atlan"}
    assert sum("/jobs/" in h for h in hits) == 1  # descriptions are read only for real matches
    row = await db.one("SELECT * FROM jobs")
    assert json.loads(row["flags"]) == ["STRETCH"] and row["route"] == "FORM" and row["score"] > 60


async def test_search_needs_a_confirmed_profile(api):
    r = await api.post("/api/commands", json={"text": "RUN"})
    assert r.status_code == 409 and r.json()["code"] == "PROFILE_NOT_CONFIRMED"
