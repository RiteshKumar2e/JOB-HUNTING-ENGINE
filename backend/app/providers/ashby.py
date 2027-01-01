from .base import Posting, Provider, guess_mode, to_utc
from ..services.text import html_to_text


class Ashby(Provider):
    name = "ashby"

    async def list_jobs(self, company, slug):
        data = await self.get(f"https://api.ashbyhq.com/posting-api/job-board/{slug}", includeCompensation="true")
        return [self._posting(company, slug, j) for j in data.get("jobs", []) if j.get("isListed", True)]

    def _posting(self, company, slug, j):
        places = [j.get("location") or "", *[(s.get("location") or "") for s in j.get("secondaryLocations") or []]]
        mode = {"remote": "remote", "hybrid": "hybrid", "onsite": "office"}.get((j.get("workplaceType") or "").lower()) or ("remote" if j.get("isRemote") else guess_mode(places[0]))
        country = ((j.get("address") or {}).get("postalAddress") or {}).get("addressCountry") or ""
        location = ", ".join(dict.fromkeys(p for p in places if p))
        # A remote job's country only restricts it when the location doesn't already include India.
        return Posting(self.name, company, slug, j["id"], (j.get("title") or "").strip(), location, country=country, remote=mode == "remote", work_mode=mode,
                       posted_at=to_utc(j.get("publishedAt")), url=j.get("jobUrl") or "", apply_url=j.get("applyUrl") or "",
                       description=html_to_text(j.get("descriptionHtml") or "") or j.get("descriptionPlain") or "",
                       salary=(j.get("compensation") or {}).get("compensationTierSummary"))
