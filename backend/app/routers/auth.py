from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Request, Response
from pydantic import AfterValidator, Field

from ..config import get_settings
from ..errors import AppError
from ..schemas import Model
from ..services import auth

router = APIRouter(prefix="/api/auth")


def _email(v: str) -> str:
    v = v.strip()
    user, at, domain = v.partition("@")
    if not (user and at and "." in domain.strip(".") and " " not in v and "@" not in domain):
        raise ValueError("enter a valid email address")
    return v


Email = Annotated[str, Field(max_length=254), AfterValidator(_email)]
NewPassword = Annotated[str, Field(min_length=10, max_length=200)]


class Register(Model):
    name: str = Field(min_length=1, max_length=80)
    email: Email
    password: NewPassword
    setup_key: str = Field("", max_length=300)
    website: str = Field("", max_length=300)  # hidden in the form: only a bot fills it


class Login(Model):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


class ChangePassword(Model):
    current: str = Field(max_length=200)
    new: NewPassword


def _remember(request: Request, response: Response, token: str) -> None:
    response.set_cookie(auth.COOKIE, token, max_age=auth.DAYS * 86400, httponly=True, samesite="lax", path="/", secure=get_settings().enforce_https or request.url.scheme == "https")


@router.get("/state")
async def state(request: Request):
    row = await auth.account()
    inside = bool(row) and await auth.signed_in(request.cookies.get(auth.COOKIE))
    return {"registered": bool(row), "signed_in": inside, "setup_key_required": bool(get_settings().app_access_token) and not row, "name": row["name"] if inside else None, "email": row["email"] if inside else None}


@router.post("/register", status_code=201)
async def register(body: Register, request: Request, response: Response):
    if body.website:
        raise AppError("This form looks like it was filled by a bot. Reload the page and try again.", "SPAM", 400)
    _remember(request, response, await auth.register(body.name.strip(), body.email, body.password, body.setup_key))
    return {"ok": True}


@router.post("/login")
async def login(body: Login, request: Request, response: Response):
    _remember(request, response, await auth.login(body.email, body.password))
    return {"ok": True}


@router.post("/logout")
async def logout(request: Request, response: Response):
    await auth.logout(request.cookies.get(auth.COOKIE))
    response.delete_cookie(auth.COOKIE, path="/")
    return {"ok": True}


@router.post("/password")
async def password(body: ChangePassword, request: Request, response: Response):
    _remember(request, response, await auth.change_password(body.current, body.new))
    return {"ok": True}
