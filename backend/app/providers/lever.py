from .base import Posting, Provider, to_utc
from ..services.text import html_to_text


class Lever(Provider):
    name = "lever"

    async def list_jobs(self, company, slug):
        data = await self.get(f"https://api.lever.co/v0/postings/{slug}", mode="json")
        return [self._posting(company, slug, j) for j in data]

    def _posting(self, company, slug, j):
        cat = j.get("categories") or {}
        mode = {"remote": "remote", "hybrid": "hybrid", "onsite": "office", "on-site": "office"}.get((j.get("workplaceType") or "").lower())
        parts = [j.get("descriptionPlain") or ""]
        for block in j.get("lists") or []:
            parts += [block.get("text") or "", html_to_text("<ul>" + (block.get("content") or "") + "</ul>")]
        parts.append(j.get("additionalPlain") or "")
        sal = j.get("salaryRange") or {}
        salary = f"{sal.get('currency', '')} {sal.get('min')}-{sal.get('max')} {sal.get('interval', '')}".strip() if sal.get("min") else None
        places = cat.get("allLocations") or [cat.get("location") or ""]
        return Posting(self.name, company, slug, j["id"], (j.get("text") or "").strip(), ", ".join(dict.fromkeys(p for p in places if p)), country=j.get("country") or "",
                       remote=mode == "remote", work_mode=mode, posted_at=to_utc(j.get("createdAt")), url=j.get("hostedUrl") or "", apply_url=j.get("applyUrl") or "",
                       description="\n".join(p.strip() for p in parts if p.strip()), salary=salary)
