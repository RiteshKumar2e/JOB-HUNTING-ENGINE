from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    turso_database_url: str = ""
    turso_auth_token: str = ""
    token_encryption_key: str = ""
    app_access_token: str = ""
    frontend_origin: str = "http://localhost:5173"
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:8000/api/gmail/callback"
    enforce_https: bool = False
    browser_channel: str = "chrome"
    browser_headless: bool = False
    timezone: str = "Asia/Kolkata"

    # Accounts. Off: one person, no sign-in. On: everyone registers and gets a database of their own.
    multi_user: bool = False
    accounts_database_url: str = ""
    accounts_auth_token: str = ""
    turso_api_token: str = ""
    turso_org: str = ""
    turso_group: str = "default"
    owner_email: str = ""
    admin_emails: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = ""

    @property
    def mail_configured(self) -> bool:
        return bool(self.smtp_host and self.mail_from)

    @property
    def admins(self) -> set[str]:
        return {e.strip().lower() for e in f"{self.owner_email},{self.admin_emails}".split(",") if e.strip()}

    @property
    def headless(self) -> bool:
        """Nobody sits at a server, so its browser never has a window."""
        return self.browser_headless or self.multi_user

    @property
    def gmail_configured(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret and self.token_encryption_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
