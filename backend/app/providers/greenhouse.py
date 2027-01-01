import html
from urllib.parse import urlparse

from .base import Posting, Provider, guess_mode, to_utc
from ..services.text import html_to_text

API = "https://boards-api.greenhouse.io/v1/boards"


class Greenhouse(Provider):
    name = "greenhouse"

    async def list_jobs(self, company, slug):
        data = await self.get(f"{API}/{slug}/jobs")
        return [self._posting(company, slug, j) for j in data.get("jobs", [])]

    def _posting(self, company, slug, j):
        loc = (j.get("location") or {}).get("name") or ""
        url = j.get("absolute_url") or ""
        host = urlparse(url).hostname or ""
        # Some companies wrap the form in their own page; the embed address is the same form on its own.
        apply_url = url if host.endswith("greenhouse.io") else f"https://boards.greenhouse.io/embed/job_app?for={slug}&token={j['id']}"
        mode = guess_mode(loc)
        return Posting(self.name, company, slug, str(j["id"]), (j.get("title") or "").strip(), loc, remote=mode == "remote", work_mode=mode,
                       posted_at=to_utc(j.get("first_published")), url=url, apply_url=apply_url)

    async def load_detail(self, p):
        j = await self.get(f"{API}/{p.company_slug}/jobs/{p.external_id}")
        p.description = html_to_text(html.unescape(j.get("content") or ""))
        return p

    async def questions(self, slug: str, job_id: str) -> list[dict]:
        j = await self.get(f"{API}/{slug}/jobs/{job_id}", questions="true")
        out = []
        for q in [*(j.get("questions") or []), *(j.get("location_questions") or [])]:
            for f in q.get("fields", []):
                if f["name"] in ("resume_text", "cover_letter_text", "latitude", "longitude") or f["type"] == "input_hidden":
                    continue
                kind = {"input_file": "file", "textarea": "textarea", "multi_value_single_select": "select", "multi_value_multi_select": "multiselect"}.get(f["type"], "text")
                out.append({"name": f["name"], "label": q.get("label") or f["name"], "required": bool(q.get("required")), "type": kind,
                            "options": [str(v["label"]) for v in f.get("values") or []]})
        for block in j.get("compliance") or []:
            for q in block.get("questions") or []:
                out.append({"name": (q.get("fields") or [{}])[0].get("name", ""), "label": q.get("label") or "", "required": bool(q.get("required")), "type": "select", "options": [], "section": "diversity"})
        for q in (j.get("demographic_questions") or {}).get("questions") or []:
            out.append({"name": str(q.get("id", "")), "label": q.get("label") or "", "required": bool(q.get("required")), "type": "select",
                        "options": [o.get("label", "") for o in q.get("answer_options") or []], "section": "diversity"})
        return out
