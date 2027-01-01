"""Jobs the user brings: a link, pasted text or a screenshot."""
from __future__ import annotations

import asyncio
import ipaddress
import json
import re
import socket
from functools import lru_cache
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

from ..errors import AppError
from ..providers import PROVIDERS, ProviderError, http_client
from ..providers.base import guess_mode, to_utc
from .automation import check_url
from .matching import INDIA
from .text import html_to_text, parse_salary

BOARDS = [("greenhouse", re.compile(r"(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io/(?:embed/job_app\?.*?for=)?([\w-]+)(?:/jobs/|.*?token=)(\d+)")), ("lever", re.compile(r"jobs\.lever\.co/([\w-]+)/([0-9a-f-]{36})")),
          ("ashby", re.compile(r"jobs\.ashbyhq\.com/([^/?#]+)/([0-9a-f-]{36})")), ("smartrecruiters", re.compile(r"(?:jobs|careers)\.smartrecruiters\.com/([\w-]+)/(\d+)"))]


def draft(**kw) -> dict:
    base = {"source": "manual", "company": "", "company_slug": "", "external_id": "", "title": "", "location": "", "work_mode": None, "posted_at": None, "url": "", "apply_url": "", "description": "", "salary": None, "note": ""}
    return {**base, **kw}


async def _public(url: str) -> None:
    """Refuse addresses inside the user's own network."""
    check_url(url)
    u = urlparse(url)
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(u.hostname, u.port or 443, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise AppError("That address doesn't exist") from exc
    if any(not ipaddress.ip_address(i[4][0].split("%")[0]).is_global for i in infos):
        raise AppError("That address isn't on the public internet")


async def from_url(url: str) -> dict:
    url = url.strip()
    host = (urlparse(url).hostname or "").lower()
    if host.endswith(("linkedin.com", "naukri.com")):
        return draft(url=url, note="LinkedIn and Naukri pages aren't opened automatically. Copy the job's title, company and description from the page into this form.")
    for name, pat in BOARDS:
        m = pat.search(url)
        if m:
            async with http_client() as http:
                provider = PROVIDERS[name](http)
                try:
                    hit = next((p for p in await provider.list_jobs(m[1].replace("-", " ").title(), m[1]) if p.external_id == m[2]), None)
                    hit = hit and (hit if hit.description else await provider.load_detail(hit))
                except ProviderError as exc:
                    raise AppError(f"Couldn't read that job: {exc}", "FETCH_FAILED", 502) from exc
            if not hit:
                raise AppError("That job isn't on the company's list any more. It's probably closed.", "JOB_CLOSED", 410)
            return draft(**{k: getattr(hit, k) for k in ("source", "company", "company_slug", "external_id", "title", "location", "work_mode", "posted_at", "url", "apply_url", "description", "salary")}, note="Read from the company's own job board. Check the company name.")
    async with http_client() as http:
        http.follow_redirects = False
        for _ in range(5):
            await _public(url)
            try:
                async with http.stream("GET", url, headers={"Accept": "text/html"}) as resp:
                    if resp.is_redirect:
                        url = urljoin(url, resp.headers["location"])
                        continue
                    if resp.status_code != 200:
                        raise AppError(f"The page returned HTTP {resp.status_code}. Paste the description instead.", "FETCH_FAILED", 502)
                    body = b""
                    async for chunk in resp.aiter_bytes():
                        body += chunk
                        if len(body) > 3_000_000:
                            raise AppError("That page is too large. Paste the description instead.")
                    return from_html(url, body.decode(resp.encoding or "utf-8", "replace"))
            except httpx.HTTPError as exc:
                raise AppError("The page couldn't be opened. Paste the description instead.", "FETCH_FAILED", 502) from exc
    raise AppError("Too many redirects")


def from_html(url: str, page: str) -> dict:
    soup = BeautifulSoup(page, "html.parser")
    for tag in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(tag.string or "")
        except ValueError:
            continue
        nodes = data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []
        job = next((n for n in nodes if isinstance(n, dict) and n.get("@type") == "JobPosting"), None)
        if job:
            places = job.get("jobLocation") or []
            places = places if isinstance(places, list) else [places]
            city = ", ".join(filter(None, (((p or {}).get("address") or {}).get("addressLocality") for p in places if isinstance(p, dict) and isinstance(p.get("address"), dict))))
            org = job.get("hiringOrganization")
            remote = job.get("jobLocationType") == "TELECOMMUTE"
            return draft(company=(org.get("name") if isinstance(org, dict) else org) or "", title=job.get("title") or "", location=city or ("Remote" if remote else ""), work_mode="remote" if remote else None,
                         posted_at=to_utc(job.get("datePosted")), url=url, apply_url=url, description=html_to_text(job.get("description") or ""), note="Read from the page's own job data.")
    for tag in soup(["nav", "header", "footer", "aside"]):
        tag.decompose()
    text = html_to_text(str(soup.body or soup))
    title = soup.find("h1")
    return draft(title=" ".join(title.get_text(" ").split()) if title else "", url=url, apply_url=url, description=text[:20000], note="This page has no structured job data. Check every field." if len(text) > 300 else "The page is built by scripts, so its text couldn't be read. Paste the description.")


def from_text(text: str) -> dict:
    lines = [x.strip() for x in text.splitlines() if x.strip()]
    if not lines:
        raise AppError("There's no text in that")
    field = lambda pat: next((m[1].strip() for x in lines if (m := re.match(rf"(?i)^(?:{pat})\s*[:\-–]\s*(.+)$", x))), "")
    title = field("job title|title|role|position|designation") or (lines[0] if len(lines[0]) < 90 else "")
    company = field("company(?: name)?|organi[sz]ation|employer")
    if not company and title:
        m = re.search(r"(?i)^(.*?)\s+(?:at|@)\s+(.+)$", title)
        if m:
            title, company = m[1], m[2]
    place = field("(?:job )?location|city|place") or next((x for x in lines[:8] if len(x) < 60 and x != title and INDIA.search(x)), "")
    link = re.search(r"https?://\S+", text)
    url = link[0].rstrip(").,") if link else ""
    hand = not url or any(b in url for b in ("linkedin.com", "naukri.com"))
    sal = parse_salary(text)
    return draft(title=title, company=company, location=place, work_mode=guess_mode(place), url=url, apply_url="" if hand else url, description=text.strip()[:20000], salary=sal["text"] if sal else None, note="Read from your text. Check the title, company and city. The posting date isn't known unless you add it.")


@lru_cache
def _ocr():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR()


async def from_image(data: bytes) -> dict:
    if len(data) > 8 * 1024 * 1024:
        raise AppError("The image is larger than 8 MB", "FILE_TOO_LARGE", 413)
    if not data.startswith((b"\x89PNG", b"\xff\xd8", b"RIFF")):
        raise AppError("Upload a PNG, JPG or WebP screenshot")
    try:
        result, _ = await asyncio.to_thread(lambda: _ocr()(data))
    except Exception as exc:
        raise AppError("The image couldn't be read") from exc
    if not result:
        raise AppError("No text found in the image")
    rows: list[list] = []
    for box, text, conf in result:
        y, h = box[0][1], box[2][1] - box[0][1]
        if float(conf) < 0.5:
            continue
        if rows and abs(rows[-1][0] - y) < h * 0.5:
            rows[-1][1].append((box[0][0], text))
        else:
            rows.append([y, [(box[0][0], text)]])
    out = from_text("\n".join(" ".join(t for _, t in sorted(r[1])) for r in rows))
    out["note"] = "Read from your screenshot by text recognition. Correct any misread words before saving."
    return out
