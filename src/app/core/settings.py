"""Environment-backed application settings."""

from functools import lru_cache
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Settings loaded from environment variables and an optional .env file."""

    app_name: str = "InterestFinder API"
    app_version: str = "1.0.0"
    environment: Literal["development", "testing", "production"] = "development"
    # the application database is postgresql; tests use their own temporary sqlite databases
    database_url: str = "postgresql+psycopg://interestfinder:interestfinder@127.0.0.1:5432/interestfinder"
    cors_origins: str = "http://localhost:5173,http://localhost:3000"
    log_level: str = "INFO"

    # Authentication settings are defined here so the authentication feature branch
    # has one shared configuration source. The secret must be replaced outside git.
    jwt_secret_key: str = "change-me-in-env"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    # an active user gets new tokens, but must log in again after this long
    session_max_hours: int = 12

    # secret "pepper" mixed into every password before hashing. keep it in the
    # environment, never in the database, so a leaked database alone is not enough
    # to crack passwords. changing it later invalidates all existing hashes.
    password_pepper: str = ""

    # login and registration attempts allowed per client address
    rate_limit_enabled: bool = True
    login_rate_limit: str = "5/minute"
    register_rate_limit: str = "10/hour"

    # reject passwords found in known data breaches (Have I Been Pwned, k-anonymity).
    # off by default so development and tests make no network calls; enable it in
    # production with BREACHED_PASSWORD_CHECK=true
    breached_password_check: bool = False

    # only trust X-Forwarded-For when the api sits behind a proxy you control
    trust_proxy_headers: bool = False

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @model_validator(mode="after")
    def validate_production_secret(self) -> "Settings":
        """Reject empty and known example secrets in production."""

        invalid_secrets = {
            "",
            "change-me-in-env",
            "paste-your-new-generated-secret-here",
        }
        if (
            self.environment == "production"
            and self.jwt_secret_key.strip().casefold() in invalid_secrets
        ):
            raise ValueError(
                "JWT_SECRET_KEY must be a non-empty, randomly generated secret "
                "in production; example placeholders are not allowed"
            )
        if self.environment == "production" and (
            len(self.password_pepper) < 16
            or self.password_pepper == "paste-your-new-generated-pepper-here"
        ):
            raise ValueError(
                "PASSWORD_PEPPER must be a random secret of at least 16 "
                "characters in production"
            )
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        """Return normalized, comma-separated CORS origins."""

        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return the cached application settings instance."""

    return Settings()
