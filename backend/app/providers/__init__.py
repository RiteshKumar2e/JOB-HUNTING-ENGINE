import httpx

from .ashby import Ashby
from .base import Posting, Provider, ProviderError
from .greenhouse import Greenhouse
from .lever import Lever
from .smartrecruiters import SmartRecruiters

PROVIDERS: dict[str, type[Provider]] = {p.name: p for p in (Greenhouse, Lever, Ashby, SmartRecruiters)}


def http_client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=httpx.Timeout(45, connect=15), follow_redirects=True, transport=transport,
                             headers={"User-Agent": "Mozilla/5.0 (compatible; personal-job-search)", "Accept": "application/json"})


__all__ = ["PROVIDERS", "Posting", "Provider", "ProviderError", "http_client"]
