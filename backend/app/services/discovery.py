"""FIND and RANK: company career systems, plus Gmail job alerts when connected."""
from __future__ import annotations

import asyncio

from ..db import audit, dumps, get_db, get_setting, now_iso, set_setting
from ..errors import AppError, NeedsSetup
from ..providers import PROVIDERS, Posting, ProviderError, http_client
from ..schemas import Profile, ScoringPrefs
from .jobs import save_postings
from .matching import city_matches, closer_titles, company_key, eligible_from_india, title_matches
from .profile import load_automation, load_prefs, require_confirmed
from .scoring import age_days
from .text import norm, parse_experience
from .tasks import Progress

CONCURRENCY = 6


def place_ok(profile: Profile, p: Posting) -> bool:
    if not eligible_from_india(p.location, p.country, p.remote):
        return False
    prefs = profile.preferences
    if p.remote:
        return "remote" in prefs.work_modes or not prefs.work_modes or any(city_matches(p.location, c) for c in prefs.cities)
    if any(city_matches(p.location, c) for c in prefs.cities):
        return True
    return bool(profile.relocation.willing) and (not profile.relocation.cities or any(city_matches(p.location, c) for c in profile.relocation.cities))


def title_ok(profile: Profile, title: str) -> bool:
    words = f" {norm(title)} "
    return bool(title_matches(title, profile.preferences.target_roles)) and not any(f" {norm(w)} " in words for w in profile.preferences.skip_title_words)


def experience_ok(profile: Profile, prefs: ScoringPrefs, p: Posting) -> bool:
    need = parse_experience(p.title, p.description)["min"]
    if need is None or profile.total_experience_months is None:
        return True
    return need <= profile.total_experience_months / 12 + prefs.experience_tolerance_years


async def check_company(http, company: dict, profile: Profile, prefs: ScoringPrefs) -> dict:
    """Everything this company has that passes title, then city, then age, then experience."""
    provider = PROVIDERS[company["provider"]](http)
    listed = await provider.list_jobs(company["name"], company["slug"])
    by_title = [p for p in listed if title_ok(profile, p.title)]
    by_place = [p for p in by_title if place_ok(profile, p)]
    fresh = [p for p in by_place if (age_days(p.posted_at) or 0) <= prefs.max_age_days]
    matches, unread = [], 0
    for p in fresh:
        try:
            p = p if p.description else await provider.load_detail(p)
        except ProviderError:
            unread += 1  # never score from a title
            continue
        if experience_ok(profile, prefs, p):
            matches.append(p)
    return {"listed": len(listed), "title": len(by_title), "place": len(by_place), "old": len(by_place) - len(fresh), "matches": matches, "unread": unread,
            "near": [p.title for p in listed if not title_ok(profile, p.title) and place_ok(profile, p)]}


async def run_search(progress: Progress, *, transport=None, company_ids: list[int] | None = None) -> dict:
    profile = await require_confirmed()
    prefs = await load_prefs()
    db = get_db()
    skip = {company_key(c) for c in profile.preferences.skip_companies}
    companies = [c for c in await db.execute("SELECT * FROM companies WHERE enabled=1 ORDER BY name") if company_key(c["name"]) not in skip and (not company_ids or c["id"] in company_ids)]
    search_id = (await db.execute("INSERT INTO searches(started_at,status) VALUES (?,?)", (now_iso(), "RUNNING"))).last_id
    found: list[Posting] = []
    totals = {"listed": 0, "title": 0, "place": 0, "old": 0, "unread": 0}
    checked, failed, done = [], [], 0
    alerts = {"emails": 0, "jobs": 0, "note": "Gmail isn't connected"}
    status = "STOPPED"
    saved = {"ids": [], "new": 0}
    near: list[str] = []
    try:
        await progress(f"Checking {len(companies)} companies")
        gate = asyncio.Semaphore(CONCURRENCY)
        async with http_client(transport) as http:
            async def one(c):
                async with gate:
                    try:
                        return c, await check_company(http, c, profile, prefs), None
                    except ProviderError as exc:
                        return c, None, str(exc)
                    except Exception as exc:  # one odd board must not end the whole search
                        return c, None, f"unexpected reply ({type(exc).__name__})"

            jobs = [asyncio.create_task(one(c)) for c in companies]
            try:
                for next_done in asyncio.as_completed(jobs):
                    c, res, err = await next_done
                    done += 1
                    if err:
                        failed.append({"company": c["name"], "error": err})
                        await progress(f"[{done}/{len(companies)}] {c['name']}: {err}", "warning")
                    else:
                        checked.append(c["name"])
                        found += res["matches"]
                        near += res["near"]
                        for k in totals:
                            totals[k] += res[k]
                        if res["matches"] or done % 10 == 0:
                            await progress(f"[{done}/{len(companies)}] {c['name']}: {res['listed']} jobs, {len(res['matches'])} match")
                    await db.execute("UPDATE companies SET last_checked_at=?, last_status=?, last_error=? WHERE id=?", (now_iso(), "FAILED" if err else "OK", err, c["id"]))
            finally:
                for j in jobs:
                    j.cancel()
            from . import gmail
            if not (await load_automation()).read_gmail:
                alerts["note"] = "Reading Gmail is switched off in Settings"
            elif await gmail.is_connected():
                try:
                    alerts = await gmail.collect_alerts(progress, http, profile)
                    found += [p for p in alerts.pop("postings") if company_key(p.company) not in skip and title_ok(profile, p.title)]
                except AppError as exc:
                    alerts = {"emails": 0, "jobs": 0, "note": exc.message}
                    await progress(f"Gmail: {exc.message}", "warning")
        saved = await save_postings(found, profile, prefs, search_id)
        status = "DONE"
    finally:
        summary = {"checked": len(checked), "checked_names": sorted(checked), "failed": failed, "alerts": alerts, "matches": len(saved["ids"]), "new": saved["new"], "dropped_old": totals["old"], "unreadable": totals["unread"],
                   "listed": totals["listed"], "title_matches": totals["title"], "place_matches": totals["place"],
                   "closer_titles": closer_titles(near, profile.preferences.target_roles) if len(saved["ids"]) < 10 else []}
        await db.execute("UPDATE searches SET finished_at=?, status=?, summary=? WHERE id=?", (now_iso(), status, dumps(summary), search_id))
    await set_setting("ranked_list", await build_list(saved["ids"]))
    await audit("search.finished", "search", search_id, {k: summary[k] for k in ("checked", "matches", "new", "dropped_old")})
    await progress(f"Done. {summary['matches']} matches, {summary['new']} new, {totals['old']} dropped as old")
    return {"search_id": search_id, **summary}


async def build_list(ids: list[int]) -> list[int]:
    """The numbered list (10 at most) that PREPARE, FILL and SUBMIT refer to."""
    if not ids:
        return []
    rows = await get_db().execute(f"SELECT id FROM jobs WHERE id IN ({','.join('?' * len(ids))}) AND flags NOT LIKE '%ALREADY APPLIED%' AND flags NOT LIKE '%SCAM RISK%' AND flags NOT LIKE '%\"OLD\"%' ORDER BY score DESC, posted_at DESC LIMIT 10", ids)
    return [r["id"] for r in rows]


async def numbers_to_jobs(numbers: list[int]) -> list[int]:
    ranked = await get_setting("ranked_list", [])
    if not ranked:
        raise NeedsSetup("There's no numbered list yet. Type RUN first.")
    bad = [n for n in numbers if not 1 <= n <= len(ranked)]
    if bad:
        raise AppError(f"No job number {', '.join(map(str, bad))}. The list has 1 to {len(ranked)}.")
    return [ranked[n - 1] for n in dict.fromkeys(numbers)]
