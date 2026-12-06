
"""Password hashing and JWT access-token utilities."""

from datetime import datetime, timedelta, timezone

import jwt
from pwdlib import PasswordHash

from app.core.settings import get_settings

# Use Argon2 to hash and verify passwords.
password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    """Return a secure hash of a password."""
    return password_hash.hash(password)


def verify_password(password: str, hashed_password: str) -> bool:
    """Check a password against its stored hash."""
    return password_hash.verify(password, hashed_password)


def create_access_token(user_id: int, logged_in_at: int | None = None) -> str:
    """Create a signed JWT access token for a user.

    logged_in_at is the login time in seconds. A refreshed token keeps the
    original login time, so a session cannot be renewed forever.
    """
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.access_token_expire_minutes)

    if logged_in_at is None:
        logged_in_at = int(now.timestamp())

    payload = {
        "sub": str(user_id),
        "exp": expires_at,
        "auth_time": logged_in_at,
    }

    return jwt.encode(
        payload,
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )


def decode_access_token(token: str) -> dict:
    """Verify a JWT and return its payload."""
    settings = get_settings()

    return jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[settings.jwt_algorithm],
    )
