"""Assisted form filling in a visible browser window.

Rules enforced in code, not by convention:
  * `fill` has no path that clicks a submit button.
  * `submit` needs the token of the exact review card the user saw, and the live form must still match it.
  * Submit is clicked once. Success is reported only from text that appears on the page afterwards.
  * CAPTCHAs, logins, tick boxes and personal declarations are left to the user.

Playwright runs in its own thread with its own event loop, because on Windows it needs a
loop type that the web server doesn't always use.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import re
import sys
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Coroutine
from urllib.parse import urlparse

from ..config import get_settings
from ..errors import AppError
from ..tenant import account_id
from .forms import match_option
from .matching import company_key, title_tokens
from .text import norm, scam_signals

SCRIPT = (Path(__file__).parent / "page_script.js").read_text(encoding="utf-8")
BLOCKED = ("linkedin.com", "naukri.com")
CLOSED = re.compile(r"(?i)no longer (?:available|accepting|open|active)|position (?:has been|is) (?:filled|closed)|job (?:has expired|is closed|not found)|page (?:not found|you(?:'re| are) looking for)")
CONFIRMED = re.compile(r"(?i)[^.!?\n]*(?:thank(?:s| you) for (?:applying|your application|submitting)|application (?:has been |was |is )?(?:successfully )?(?:submitted|received)|(?:successfully|you(?:'ve| have)) (?:submitted|applied)|(?:we(?:'ve| have)) received your application)[^.!?\n]*[.!?]?")
SUBMIT = re.compile(r"(?i)^(?:submit(?: (?:my |your )?application)?|send (?:my )?application|apply|apply now|submit & apply|complete application)$")
NEXT = re.compile(r"(?i)^(?:next|continue|next step|save and continue|save & continue)\W*$")


@dataclass
class Session:
    page: Any
    context: Any
    busy: bool = True
    fields: list[dict] = field(default_factory=list)


class Paused(AppError):
    """The user has something to do in the window, then continues."""

    def __init__(self, message: str, **extra):
        if get_settings().multi_user:  # nobody can reach the server's window
            message = "This form needs something only you can do on its page, such as a CAPTCHA or signing in. Open the posting and use the Paste Pack."
        super().__init__(message, "PAUSED", 409, **extra)


class BrowserWorker:
    settle_polls = 24  # half-seconds to wait for a form to appear
    confirm_polls = 40  # half-seconds to wait for a confirmation after Submit

    def __init__(self) -> None:
        self._loop: asyncio.AbstractEventLoop | None = None
        self._pw = self._browser = None
        self.sessions: dict[tuple[int, int], Session] = {}  # (account, application)
        self._lock = threading.Lock()

    async def call(self, coro: Coroutine) -> Any:
        with self._lock:
            if self._loop is None:
                self._loop = asyncio.ProactorEventLoop() if sys.platform == "win32" else asyncio.new_event_loop()
                threading.Thread(target=self._loop.run_forever, name="browser", daemon=True).start()
        return await asyncio.wrap_future(asyncio.run_coroutine_threadsafe(coro, self._loop))

    async def _open(self, headless: bool | None = None):
        from playwright.async_api import Error, async_playwright
        if self._browser and self._browser.is_connected():
            return self._browser
        s = get_settings()
        self._pw = self._pw or await async_playwright().start()
        try:
            self._browser = await self._pw.chromium.launch(channel=None if s.browser_channel == "chromium" else s.browser_channel, headless=s.headless if headless is None else headless)
        except Error as exc:
            raise AppError(f"Couldn't start the browser “{s.browser_channel}”. Check BROWSER_CHANNEL in backend/.env.", "BROWSER_UNAVAILABLE", 503) from exc
        return self._browser

    # ---- calls made from the web app ----

    async def inspect(self, url: str) -> list[dict]:
        return await self.call(self._inspect(url))

    async def fill(self, app_id: int, job: dict, fields: list[dict], resume: tuple[str, bytes]) -> dict:
        return await self.call(self._fill(app_id, job, fields, resume))

    async def snapshot(self, app_id: int) -> dict:
        return await self.call(self._snapshot(app_id))

    async def submit(self, app_id: int, token: str, resume_id: int) -> dict:
        return await self.call(self._submit(app_id, token, resume_id))

    async def close(self, app_id: int) -> None:
        if (account_id(), app_id) in self.sessions:
            await self.call(self._close(app_id))

    async def stop(self) -> None:
        if self._loop:
            await self.call(self._stop())

    async def shutdown(self) -> None:
        """The backend is closing: give up every form that is being filled."""
        if self._loop:
            for owner, app_id in [k for k, s in self.sessions.items() if s.busy]:
                s = self.sessions.pop((owner, app_id))
                try:
                    await self.call(s.context.close())
                except Exception:
                    pass

    async def forget(self) -> None:
        """Closes every form of this account."""
        if self._loop:
            await self.call(self._stop(everything=True))

    def is_open(self, app_id: int) -> bool:
        s = self.sessions.get((account_id(), app_id))
        return bool(s) and not s.page.is_closed()

    # ---- inside the browser thread ----

    async def _close(self, app_id: int) -> None:
        s = self.sessions.pop((account_id(), app_id), None)
        if s:
            try:
                await s.context.close()
            except Exception:
                pass  # the user already closed the window

    async def _stop(self, everything: bool = False) -> None:
        for app_id in [a for (owner, a), s in self.sessions.items() if owner == account_id() and (s.busy or everything)]:
            await self._close(app_id)

    async def _goto(self, page, url: str) -> dict:
        from playwright.async_api import Error
        check_url(url)
        try:
            resp = await page.goto(url, wait_until="domcontentloaded", timeout=45000)
        except Error as exc:
            raise AppError(f"The form didn't open ({str(exc).splitlines()[0][:120]})", "PAGE_ERROR", 502) from exc
        if resp and resp.status in (404, 410):
            raise AppError("This job is closed. The page no longer exists.", "JOB_CLOSED", 410)
        state = await self._settled(page)
        if not state["fields"] and CLOSED.search(state["text"]):
            raise AppError("This job is closed: “" + CLOSED.search(state["text"])[0] + "”", "JOB_CLOSED", 410)
        check_url(state["url"])
        return state

    async def _settled(self, page) -> dict:
        """Wait until the number of fields stops changing (forms are often built by scripts)."""
        last, state = -1, None
        for _ in range(self.settle_polls):
            state = await page.evaluate(SCRIPT)
            if state["fields"] and len(state["fields"]) == last or (not state["fields"] and CLOSED.search(state["text"])):
                break
            last = len(state["fields"])
            await page.wait_for_timeout(500)
        return state

    async def _inspect(self, url: str) -> list[dict]:
        """Read the questions without filling anything."""
        browser = await self._open()
        context = await browser.new_context()
        try:
            page = await context.new_page()
            state = await self._goto(page, url)
            for f in state["fields"]:
                if f["type"] == "combobox":
                    f["options"] = []
            return state["fields"]
        finally:
            await context.close()

    async def _fill(self, app_id: int, job: dict, prepared: list[dict], resume: tuple[str, bytes]) -> dict:
        resuming = self.is_open(app_id)
        if resuming:
            s = self.sessions[account_id(), app_id]
            s.busy = True
            state = await self._settled(s.page)
        else:
            await self._close(app_id)
            browser = await self._open()
            context = await browser.new_context(no_viewport=not get_settings().headless)
            s = self.sessions[account_id(), app_id] = Session(await context.new_page(), context)
        keep = False
        try:
            if not resuming:
                state = await self._goto(s.page, job["apply_url"])
            notes = self._verify(state, job)
            scam = [x for x in scam_signals(state["text"]) if x.startswith("Asks")]
            if scam:
                raise AppError("Stopped. " + scam[0], "SCAM_RISK", 409)
            keep = True  # from here on the user may need the window
            for _ in range(8):
                self._need_user(state)
                await self._fill_page(s.page, state, prepared, resume)
                state = await self._settled(s.page)
                submit = [b for b in state["buttons"] if SUBMIT.match(b["text"])]
                onward = [b for b in state["buttons"] if NEXT.match(b["text"])]
                if submit or not onward:
                    break
                if len(onward) > 1 or onward[0]["submits"]:
                    notes.append(f"Stopped at “{onward[0]['text']}” because it may submit the form. Press it yourself if it's safe, then choose Continue.")
                    break
                blank = [f["label"] for f in state["fields"] if f["required"] and not f["value"]]
                if blank:
                    raise Paused("This page has required fields only you can fill: " + "; ".join(blank[:6]) + ". Do that in the window, then choose Continue.")
                before = [f["label"] for f in state["fields"]]
                await s.page.click(f"[data-jh='{onward[0]['id']}']")
                await s.page.wait_for_timeout(1200)
                state = await self._settled(s.page)
                if [f["label"] for f in state["fields"]] == before:
                    raise Paused("The form didn't move to the next page. Check the window for an error, fix it, then choose Continue.")
            s.fields = prepared
            return {"notes": notes, **self._card(state, prepared)}
        except Paused:
            raise
        except BaseException:
            if not keep or not resuming:
                await self._close(app_id)
            raise
        finally:
            s.busy = False

    def _verify(self, state: dict, job: dict) -> list[str]:
        page = norm(state["title"] + " " + state["text"])
        want, have = title_tokens(job["title"]), title_tokens(page)
        if want and len(want & have) / len(want) < 0.75:
            raise AppError(f"Stopped. The page doesn't mention the role “{job['title']}”, so this may be the wrong form.", "WRONG_PAGE", 409)
        slug = norm(job.get("company_slug") or "")
        where = page + " " + norm(state["url"])
        if company_key(job["company"]) not in where and (not slug or slug not in where):
            raise AppError(f"Stopped. The page doesn't mention {job['company']}, so this may be the wrong form.", "WRONG_PAGE", 409)
        place = norm(re.split(r"[,;(-]", job.get("location") or "")[0])
        return [] if not place or place in page else [f"The form doesn't mention the city ({job['location']}). Check it's the right location."]

    def _need_user(self, state: dict) -> None:
        if any(f["type"] == "password" for f in state["fields"]):
            raise Paused("The site wants you to sign in or create an account. Do that in the window, then choose Continue.")
        if not state["fields"]:
            if state["captcha"]:
                raise Paused("There's a CAPTCHA. Solve it in the window, then choose Continue.")
            raise Paused("No form fields are visible. If there's an Apply button, press it in the window, then choose Continue.")

    async def _fill_page(self, page, state: dict, prepared: list[dict], resume: tuple[str, bytes]) -> None:
        from playwright.async_api import Error
        # The resume goes first: many forms read it and overwrite other fields.
        for f in state["fields"]:
            want = find_prepared(f, prepared)
            if f["type"] == "file" and want and want["value"] == "[resume]" and not f["value"] and resume[0] not in state["text"]:
                await page.set_input_files(f"[data-jh='{f['id']}']", {"name": resume[0], "mimeType": "application/pdf", "buffer": resume[1]})
                await page.wait_for_timeout(3000)
                state = await self._settled(page)
                break
        for f in state["fields"]:
            want = find_prepared(f, prepared)
            if not want or want["status"] != "READY" or not want["value"] or f["type"] in ("file", "checkbox", "multiselect", "password") or f["value"] == want["value"]:
                continue
            target = f"[data-jh='{f['id']}']"
            try:
                if f["type"] in ("text", "textarea", "number", "date"):
                    await page.fill(target, want["value"], timeout=5000)
                elif f["type"] == "select":
                    choice = match_option(want["value"], f["options"])
                    if choice:
                        await page.select_option(target, label=choice, timeout=5000)
                elif f["type"] == "radio":
                    choice = match_option(want["value"], f["options"])
                    if choice:
                        await page.check(f"[data-jh='{f['ids'][f['options'].index(choice)]}']", force=True, timeout=5000)
                elif f["type"] == "combobox":
                    await self._pick(page, target, want["value"])
            except (Error, ValueError):
                pass  # the review card compares what was wanted with what the form shows

    async def _pick(self, page, target: str, value: str) -> None:
        """Choose from a searchable dropdown, only when one option clearly says the same thing."""
        await page.click(target, timeout=5000)
        await page.fill(target, re.split(r"[,(]", value)[0], timeout=5000)
        await page.wait_for_timeout(900)
        options = page.locator("[role=option]:visible")
        texts = [" ".join(t.split()) for t in await options.all_inner_texts()]
        choice = match_option(value, texts)
        if choice:
            await options.nth(texts.index(choice)).click(timeout=5000)
        else:
            await page.fill(target, "", timeout=5000)
            await page.keyboard.press("Escape")

    def _card(self, state: dict, prepared: list[dict]) -> dict:
        rows = []
        for f in state["fields"]:
            want = find_prepared(f, prepared) or {}
            hand = f["type"] in ("checkbox", "multiselect", "password") or want.get("status") == "LEFT FOR YOU"
            row = {"label": re.sub(r"\s*[*✱]+$", "", f["label"]), "type": f["type"], "required": f["required"], "value": f["value"], "expected": "" if want.get("value") == "[resume]" else want.get("value", ""), "left_for_you": hand}
            row["problem"] = ("Left for you" if hand and not f["value"] else "Required and still empty" if f["required"] and not f["value"] else
                              "Different from the prepared answer" if row["expected"] and not hand and norm(row["expected"]) != norm(f["value"]) else "")
            rows.append(row)
        return {"url": state["url"], "rows": rows, "captcha": state["captcha"], "submit_button": next((b["text"] for b in state["buttons"] if SUBMIT.match(b["text"])), None)}

    async def _snapshot(self, app_id: int) -> dict:
        if not self.is_open(app_id):
            raise AppError("The form window isn't open any more. Run FILL again.", "NO_SESSION", 409)
        s = self.sessions[account_id(), app_id]
        return self._card(await self._settled(s.page), s.fields)

    async def _submit(self, app_id: int, token: str, resume_id: int) -> dict:
        from playwright.async_api import Error
        card = await self._snapshot(app_id)
        if card_token(app_id, resume_id, card) != token:
            return {"outcome": "CHANGED", "card": card}
        s = self.sessions[account_id(), app_id]
        state = await s.page.evaluate(SCRIPT)
        buttons = [b for b in state["buttons"] if SUBMIT.match(b["text"])]
        if len(buttons) != 1:
            raise AppError("Couldn't tell which button submits this form, so nothing was clicked. Press it yourself in the window, then choose “I submitted it myself”.", "NO_SUBMIT_BUTTON", 409)
        before = {m[0].strip() for m in CONFIRMED.finditer(state["text"])}
        s.busy = True
        try:
            await s.page.click(f"[data-jh='{buttons[0]['id']}']", timeout=10000, no_wait_after=True)
            for _ in range(self.confirm_polls):
                await s.page.wait_for_timeout(500)
                try:
                    text = await s.page.evaluate("document.body.innerText")
                except Error:
                    continue  # mid-navigation
                found = next((m[0].strip() for m in CONFIRMED.finditer(text) if m[0].strip() not in before), None)
                if found:
                    return {"outcome": "CONFIRMED", "confirmation": found[:400], "url": s.page.url}
            return {"outcome": "UNCLEAR", "url": s.page.url}
        except Error as exc:
            return {"outcome": "UNCLEAR", "url": "", "detail": str(exc).splitlines()[0][:160]}
        finally:
            s.busy = False


def check_url(url: str) -> None:
    host = (urlparse(url).hostname or "").lower()
    if urlparse(url).scheme not in ("http", "https") or not host:
        raise AppError("That isn't a web address")
    if any(host == b or host.endswith("." + b) for b in BLOCKED):
        raise AppError("LinkedIn and Naukri don't allow automation. Apply there by hand with the Paste Pack.", "BY_HAND_ONLY", 409)


def find_prepared(f: dict, prepared: list[dict]) -> dict | None:
    """Same field by name first, then by question text."""
    name = f["name"].removesuffix("[]")
    hit = next((p for p in prepared if p.get("name") and name and p["name"].removesuffix("[]") == name), None)
    label = norm(f["label"])
    return hit or next((p for p in prepared if label and norm(p["label"]) == label), None)


def card_token(app_id: int, resume_id: int, card: dict) -> str:
    seen = [app_id, resume_id, card["url"], [[r["label"], r["value"]] for r in card["rows"]]]
    return hashlib.sha256(json.dumps(seen, ensure_ascii=False).encode()).hexdigest()


worker = BrowserWorker()
