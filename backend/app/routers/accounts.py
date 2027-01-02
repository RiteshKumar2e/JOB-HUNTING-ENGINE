from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import EmailStr, Field, field_validator

from ..config import get_settings
from ..errors import NotFound
from ..schemas import Model
from ..security import COOKIE
from ..services import accounts, daily
from ..services.tasks import tasks
from ..tenant import current


def _only_with_accounts() -> None:
    if not get_settings().multi_user:
        raise NotFound("Page")


router = APIRouter(prefix="/api", dependencies=[Depends(_only_with_accounts)])
Password = Annotated[str, Field(min_length=10, max_length=200)]


class Email(Model):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def lower(cls, v: str) -> str:
        return v.strip().lower()


class RegisterIn(Email):
    name: str = Field(min_length=1, max_length=80)
    password: Password


class LoginIn(Email):
    password: str = Field(min_length=1, max_length=200)


class TokenIn(Model):
    token: str = Field(min_length=20, max_length=100)


class ResetIn(TokenIn):
    password: Password


class ChangeIn(Model):
    old: str = Field(min_length=1, max_length=200)
    new: Password


class ConfirmIn(Model):
    password: str = Field(min_length=1, max_length=200)


class PauseIn(Model):
    paused: bool


def _ip(request: Request) -> str:
    return request.client.host if request.client else ""


@router.post("/auth/register", status_code=202)
async def register(body: RegisterIn, request: Request):
    await accounts.register(body.name.strip(), body.email, body.password, _ip(request))
    return {"message": "Check your email to finish"}


@router.post("/auth/verify")
async def verify(body: TokenIn):
    await accounts.verify(body.token)
    return {"ok": True}


@router.post("/auth/login")
async def login(body: LoginIn, request: Request, response: Response):
    token = await accounts.login(body.email, body.password, _ip(request), request.headers.get("user-agent", ""))
    response.set_cookie(COOKIE, token, max_age=accounts.SESSION_DAYS * 86400, httponly=True, samesite="lax", secure=get_settings().enforce_https or get_settings().frontend_origin.startswith("https"), path="/api")
    return {"ok": True}


@router.post("/auth/logout")
async def logout(request: Request, response: Response):
    await accounts.logout(request.cookies.get(COOKIE, ""))
    response.delete_cookie(COOKIE, path="/api")
    return {"ok": True}


@router.post("/auth/forgot", status_code=202)
async def forgot(body: Email, request: Request):
    await accounts.forgot(body.email, _ip(request))
    return {"message": "If that address has an account, an email is on its way"}


@router.post("/auth/reset")
async def reset(body: ResetIn):
    await accounts.reset(body.token, body.password)
    return {"ok": True}


@router.get("/account")
async def me(request: Request):
    return await accounts.me(current.get().account_id, request.cookies.get(COOKIE, ""))


@router.post("/account/password")
async def change_password(body: ChangeIn, request: Request):
    await accounts.change_password(current.get().account_id, body.old, body.new, request.cookies.get(COOKIE, ""))
    return {"ok": True}


@router.delete("/account/sessions/{which}")
async def end_sessions(which: str, request: Request):
    await accounts.end_sessions(current.get().account_id, which, request.cookies.get(COOKIE, ""))
    return await me(request)


@router.get("/account/export")
async def export():
    return Response(await accounts.export(current.get()), media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="jobhunt-data.zip"'})


@router.post("/account/delete")
async def delete(body: ConfirmIn, response: Response):
    await accounts.delete(current.get(), body.password)
    response.delete_cookie(COOKIE, path="/api")
    return {"ok": True}


@router.get("/admin")
async def admin():
    return {**await accounts.admin_report(), "daily_runs_now": sum(n == "DAILY" for n, _ in tasks.running.values()), "at_once": daily.AT_ONCE}


@router.put("/admin/automation")
async def pause(body: PauseIn):
    await accounts.pause(body.paused)
    daily.cut_short = "Daily runs are paused for everyone" if body.paused else ""
    if body.paused:
        for name, task in list(tasks.running.values()):
            if name == "DAILY":
                task.cancel()
    return await admin()
