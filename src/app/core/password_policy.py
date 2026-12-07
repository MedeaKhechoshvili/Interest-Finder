"""Password strength rules and an optional breached-password check."""

import hashlib
import logging
import string

import httpx

logger = logging.getLogger(__name__)

MIN_PASSWORD_LENGTH = 12

# Common passwords, compared after lowercasing and removing trailing digits and
# symbols, so "Password123456!" is caught by the entry "password".
_COMMON_BASES = frozenset(
    """
    password passw0rd p4ssword passwort pass admin administrator root user guest
    login welcome letmein changeme default secret master hello iloveyou
    qwerty qwertyuiop qwertyuiopasdfghjkl asdfgh asdfghjkl zxcvbn zxcvbnm
    azerty abcdef abcdefgh abcdefghijkl abcd monkey dragon football baseball
    basketball soccer hockey batman superman spiderman pokemon starwars
    sunshine princess shadow master trustno1 whatever freedom computer internet
    michael jennifer jordan charlie thomas hunter ginger buster
    interestfinder interest finder movies books music
    """.split()
)

_COMMON_EXACT = frozenset(
    {
        "123456789012",
        "1234567890123",
        "12345678901234",
        "111111111111",
        "000000000000",
        "aaaaaaaaaaaa",
        "1q2w3e4r5t6y",
        "1qaz2wsx3edc",
        "qwertyuiop12",
        "iloveyou1234",
    }
)

_TRAILING = string.digits + string.punctuation + " "


def password_problem(password: str, email: str = "") -> str | None:
    """Return a message describing why a password is too weak, or None if fine."""

    if len(password) < MIN_PASSWORD_LENGTH:
        return f"Password must be at least {MIN_PASSWORD_LENGTH} characters long"

    lowered = password.lower()

    if len(set(lowered)) <= 3:
        return "Password is too repetitive"

    if lowered in _COMMON_EXACT or lowered.rstrip(_TRAILING) in _COMMON_BASES:
        return "That password is too common. Choose something less guessable"

    local_part = email.split("@", 1)[0].lower()
    if len(local_part) >= 4 and local_part in lowered:
        return "Password must not contain your email address"

    return None


def is_breached_password(password: str, timeout: float = 3.0) -> bool:
    """Check the Have I Been Pwned range API using k-anonymity.

    Only the first 5 characters of the SHA-1 hash leave this server, never the
    password or its full hash. If the service cannot be reached, the check
    passes so a third-party outage never blocks registration.
    """

    digest = hashlib.sha1(password.encode("utf-8")).hexdigest().upper()  # noqa: S324
    prefix, suffix = digest[:5], digest[5:]

    try:
        response = httpx.get(
            f"https://api.pwnedpasswords.com/range/{prefix}",
            headers={"Add-Padding": "true"},
            timeout=timeout,
        )
        response.raise_for_status()
    except httpx.HTTPError:
        logger.warning("Breached-password check unavailable; skipping")
        return False

    for line in response.text.splitlines():
        candidate, _, count = line.partition(":")
        # padded entries have a count of 0 and are not real matches
        if candidate.strip() == suffix and count.strip() != "0":
            return True

    return False
