from __future__ import annotations

import asyncio
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timezone

import httpx


@dataclass
class Posting:
    source: str
    company: str
    company_slug: str
    external_id: str
    title: str
    location: str = ""
    country: str = ""
    remote: bool = False
    work_mode: str | None = None  # remote | hybrid | office, only when the posting says so
    posted_at: str | None = None
    url: str = ""
    apply_url: str = ""
    description: str = ""
    salary: str | None = None
    raw: dict = field(default_factory=dict, repr=False)


class ProviderError(Exception):
    pass


def to_utc(value: str | int | float | None) -> str | None:
    """ISO string or epoch milliseconds to UTC ISO. Unreadable dates become None, never a guess."""
    if value in (None, ""):
        return None
    try:
        if isinstance(value, (int, float)):
            dt = datetime.fromtimestamp(value / 1000, timezone.utc)
        else:
            head, dot, tail = value.replace("Z", "+00:00").partition(".")
            zone = tail.lstrip("0123456789")  # Python 3.10 can't read every fraction length, so drop it
            dt = datetime.fromisoformat(head + zone)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
    except (ValueError, OSError, OverflowError):
        return None
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def guess_mode(location: str) -> str | None:
    low = location.lower()
    return "remote" if "remote" in low else "hybrid" if "hybrid" in low else None


class Provider(ABC):
    name: str

    def __init__(self, http: httpx.AsyncClient):
        self.http = http

    async def get(self, url: str, **params):
        for attempt in range(3):
            try:
                resp = await self.http.get(url, params=params or None)
            except httpx.HTTPError as exc:
                if attempt == 2:
                    raise ProviderError(f"network error: {type(exc).__name__}") from exc
            else:
                if resp.status_code == 200:
                    try:
                        return resp.json()
                    except ValueError as exc:
                        raise ProviderError("the address did not return JSON") from exc
                if resp.status_code == 404:
                    raise ProviderError("address not found (404). The company may have changed systems")
                if resp.status_code not in (429, 500, 502, 503, 504) or attempt == 2:
                    raise ProviderError(f"HTTP {resp.status_code}")
            await asyncio.sleep(1.5 * (attempt + 1))

    @abstractmethod
    async def list_jobs(self, company: str, slug: str) -> list[Posting]: ...

    async def load_detail(self, posting: Posting) -> Posting:
        """Fill in the description when the list call doesn't include it."""
        return posting
