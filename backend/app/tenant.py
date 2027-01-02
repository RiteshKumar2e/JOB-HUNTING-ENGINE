"""Whose data the current request or background task may touch.

With MULTI_USER each account has a Turso database of its own, and this is the only way to reach one.
Work that has no account gets an error, never somebody else's data. Background tasks inherit the
account of the request that started them.
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .db import Database


@dataclass(frozen=True)
class Tenant:
    account_id: int
    email: str
    plan: str
    db: "Database"


current: ContextVar[Tenant | None] = ContextVar("tenant", default=None)


def account_id() -> int:
    """0 when this installation has no accounts."""
    t = current.get()
    return t.account_id if t else 0


@contextmanager
def acting_as(tenant: Tenant):
    token = current.set(tenant)
    try:
        yield tenant
    finally:
        current.reset(token)
