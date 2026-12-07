"""Rate limiting for login and registration to slow down password guessing."""

from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.settings import get_settings


def client_key(request: Request) -> str:
    """Identify the client by address.

    Behind a trusted proxy every request looks like it comes from the proxy, so
    the real address is read from X-Forwarded-For. This is off by default
    because the header can be forged when the API is exposed directly.
    """
    settings = get_settings()
    if settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return get_remote_address(request)


limiter = Limiter(
    key_func=client_key,
    enabled=get_settings().rate_limit_enabled,
)


def login_limit() -> str:
    return get_settings().login_rate_limit


def register_limit() -> str:
    return get_settings().register_rate_limit
