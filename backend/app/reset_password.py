"""For a forgotten password. Run from backend/:  python -m app.reset_password"""
import asyncio
from getpass import getpass

from .db import get_db
from .services import auth


async def main() -> None:
    try:
        row = await auth.account()
        if not row:
            print("There's no account yet. Create one in the web app.")
            return
        new = getpass(f"New password for {row['email']} (10 characters or more): ")
        if len(new) < 10:
            print("Too short. Nothing was changed.")
        elif new != getpass("Again: "):
            print("They don't match. Nothing was changed.")
        else:
            await auth.set_password(new)
            print("Password changed. Every device was signed out.")
    finally:
        await get_db().close()


if __name__ == "__main__":
    asyncio.run(main())
