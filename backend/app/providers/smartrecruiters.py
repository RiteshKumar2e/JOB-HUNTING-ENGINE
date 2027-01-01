from .base import Posting, Provider, to_utc
from ..services.text import html_to_text

API = "https://api.smartrecruiters.com/v1/companies"


class SmartRecruiters(Provider):
    name = "smartrecruiters"

    async def list_jobs(self, company, slug):
        out, offset = [], 0
        while True:
            data = await self.get(f"{API}/{slug}/postings", country="in", limit=100, offset=offset)
            rows = data.get("content", [])
            out += [self._posting(company, slug, j) for j in rows]
            offset += len(rows)
            if not rows or offset >= min(data.get("totalFound", 0), 1000):
                return out

    def _posting(self, company, slug, j):
        loc = j.get("location") or {}
        mode = "remote" if loc.get("remote") else "hybrid" if loc.get("hybrid") else None
        place = ", ".join(x for x in (loc.get("city"), loc.get("region"), "India" if loc.get("country") == "in" else (loc.get("country") or "").upper()) if x)
        return Posting(self.name, company, slug, str(j["id"]), (j.get("name") or "").strip(), place, country=loc.get("country") or "", remote=mode == "remote", work_mode=mode,
                       posted_at=to_utc(j.get("releasedDate")), url=f"https://jobs.smartrecruiters.com/{slug}/{j['id']}", apply_url=f"https://jobs.smartrecruiters.com/{slug}/{j['id']}")

    async def load_detail(self, p):
        j = await self.get(f"{API}/{p.company_slug}/postings/{p.external_id}")
        sections = (j.get("jobAd") or {}).get("sections") or {}
        parts = []
        for key in ("jobDescription", "qualifications", "additionalInformation", "companyDescription"):
            s = sections.get(key) or {}
            if s.get("text"):
                parts += [s.get("title") or "", html_to_text(s["text"])]
        p.description = "\n".join(x for x in parts if x)
        p.url = j.get("postingUrl") or p.url
        p.apply_url = j.get("applyUrl") or p.apply_url
        return p
