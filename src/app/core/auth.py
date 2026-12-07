
"""Password hashing and JWT access-token utilities."""

import hashlib
import hmac
from datetime import datetime, timedelta, timezone

import jwt
from pwdlib import PasswordHash

from app.core.settings import get_settings

# Use Argon2 to hash and verify passwords.
password_hash = PasswordHash.recommended()


def _apply_pepper(password: str) -> str:
    """Mix the secret pepper into a password before hashing.

    HMAC-SHA256 with the pepper as the key gives a fixed-length value, so very
    long passwords are handled and the raw password never reaches the hasher.
    """
    pepper = get_settings().password_pepper.encode("utf-8")
    return hmac.new(pepper, password.encode("utf-8"), hashlib.sha256).hexdigest()


def hash_password(password: str) -> str:
    """Return a secure Argon2id hash of a peppered password."""
    return password_hash.hash(_apply_pepper(password))


def verify_password(password: str, hashed_password: str) -> bool:
    """Check a password against its stored hash."""
    return password_hash.verify(_apply_pepper(password), hashed_password)


# A real hash that no password matches. Login checks against it when the email
# is unknown so a missing account takes as long as a wrong password and the
# response time does not reveal which emails are registered.
_DUMMY_HASH: str | None = None


def verify_password_or_dummy(password: str, hashed_password: str | None) -> bool:
    """Verify a password in constant-ish time even when there is no account."""
    global _DUMMY_HASH
    if hashed_password is None:
        if _DUMMY_HASH is None:
            _DUMMY_HASH = hash_password("timing-equalizer-not-a-real-password")
        verify_password(password, _DUMMY_HASH)
        return False
    return verify_password(password, hashed_password)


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
