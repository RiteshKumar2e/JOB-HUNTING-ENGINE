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

    @property
    def gmail_configured(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret and self.token_encryption_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
