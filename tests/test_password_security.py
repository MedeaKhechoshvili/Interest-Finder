"""Tests for rate limiting, login timing, pepper, and password rules."""

import pytest
from sqlalchemy import select

from app.core import auth as auth_module
from app.core.auth import hash_password, verify_password, verify_password_or_dummy
from app.core.limiter import limiter
from app.core.password_policy import is_breached_password, password_problem
from app.core.settings import get_settings

from tests.test_auth import client, login_user, register_user  # noqa: F401


# ---------- password rules ----------


@pytest.mark.parametrize(
    "password",
    [
        "short1!",  # too short
        "Password123456!",  # common word with digits and symbols
        "123456789012",
        "aaaaaaaaaaaaaaaa",  # repetitive
        "student@example.com-1",  # contains the email address
    ],
)
def test_weak_passwords_are_rejected(password):
    assert password_problem(password, "student@example.com") is not None


def test_strong_password_is_accepted():
    assert password_problem("correct horse battery staple", "student@example.com") is None


def test_registration_rejects_weak_password(client):  # noqa: F811
    response = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Test Student",
            "email": "weak@example.com",
            "password": "Password123456!",
            "terms_accepted": True,
        },
    )
    assert response.status_code == 422
    assert "Password123456!" not in response.text


def test_registration_rejects_eight_character_password(client):  # noqa: F811
    response = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Test Student",
            "email": "eight@example.com",
            "password": "Xk9#mP2q",
            "terms_accepted": True,
        },
    )
    assert response.status_code == 422


# ---------- pepper ----------


def test_pepper_changes_the_hash_result(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "password_pepper", "pepper-one-0123456789")
    stored = hash_password("a-long-test-password-1")
    assert verify_password("a-long-test-password-1", stored)

    monkeypatch.setattr(settings, "password_pepper", "pepper-two-9876543210")
    assert not verify_password("a-long-test-password-1", stored)


def test_stored_hash_is_argon2id_and_not_the_password():
    stored = hash_password("a-long-test-password-1")
    assert stored.startswith("$argon2id$")
    assert "a-long-test-password-1" not in stored


# ---------- login timing / unknown accounts ----------


def test_unknown_email_still_runs_a_password_check(monkeypatch):
    calls = []
    real_verify = auth_module.verify_password

    def spy(password, hashed):
        calls.append(hashed)
        return real_verify(password, hashed)

    monkeypatch.setattr(auth_module, "verify_password", spy)

    assert verify_password_or_dummy("whatever-password-1", None) is False
    assert len(calls) == 1
    assert calls[0].startswith("$argon2id$")


def test_login_responses_match_for_unknown_and_wrong_password(client):  # noqa: F811
    register_user(client)

    unknown = client.post(
        "/api/v1/auth/login",
        data={"username": "nobody@example.com", "password": "TestPassword123!"},
    )
    wrong = client.post(
        "/api/v1/auth/login",
        data={"username": "student@example.com", "password": "WrongPassword123!"},
    )

    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json()["error"]["message"] == wrong.json()["error"]["message"]


def test_correct_login_still_works_with_pepper(client):  # noqa: F811
    register_user(client)
    assert login_user(client).status_code == 200


# ---------- rate limiting ----------


@pytest.fixture
def rate_limited(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "login_rate_limit", "3/minute")
    monkeypatch.setattr(settings, "register_rate_limit", "2/minute")
    limiter.reset()
    limiter.enabled = True
    yield
    limiter.enabled = False
    limiter.reset()


def test_login_is_rate_limited(client, rate_limited):  # noqa: F811
    register_user(client)

    statuses = [
        client.post(
            "/api/v1/auth/login",
            data={"username": "student@example.com", "password": "WrongPassword123!"},
        ).status_code
        for _ in range(5)
    ]

    assert statuses[:3] == [401, 401, 401]
    assert statuses[3:] == [429, 429]


def test_rate_limit_uses_standard_error_envelope(client, rate_limited):  # noqa: F811
    for _ in range(3):
        login_user(client)

    blocked = login_user(client)

    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "RATE_LIMITED"
    assert "Retry-After" in blocked.headers


def test_correct_password_is_also_blocked_after_limit(client, rate_limited):  # noqa: F811
    register_user(client)  # counts against the register limit only
    for _ in range(3):
        client.post(
            "/api/v1/auth/login",
            data={"username": "student@example.com", "password": "WrongPassword123!"},
        )

    assert login_user(client).status_code == 429


def test_registration_is_rate_limited(client, rate_limited):  # noqa: F811
    results = [
        register_user(client, email=f"user{i}@example.com").status_code
        for i in range(4)
    ]
    assert results[:2] == [201, 201]
    assert results[2:] == [429, 429]


# ---------- breached-password check ----------


class _FakeResponse:
    def __init__(self, text, status=200):
        self.text = text
        self.status = status

    def raise_for_status(self):
        import httpx

        if self.status >= 400:
            raise httpx.HTTPStatusError("bad", request=None, response=None)


def test_breached_password_is_detected(monkeypatch):
    import hashlib

    password = "a-long-test-password-1"
    suffix = hashlib.sha1(password.encode()).hexdigest().upper()[5:]

    seen = {}

    def fake_get(url, **kwargs):
        seen["url"] = url
        return _FakeResponse(f"0000000000000000000000000000000000A:1\n{suffix}:42\n")

    monkeypatch.setattr("app.core.password_policy.httpx.get", fake_get)

    assert is_breached_password(password) is True
    # only a 5-character prefix of the hash is sent, never the password
    assert len(seen["url"].rsplit("/", 1)[1]) == 5
    assert password not in seen["url"]


def test_padded_zero_count_entries_are_not_matches(monkeypatch):
    import hashlib

    password = "a-long-test-password-1"
    suffix = hashlib.sha1(password.encode()).hexdigest().upper()[5:]
    monkeypatch.setattr(
        "app.core.password_policy.httpx.get",
        lambda url, **kw: _FakeResponse(f"{suffix}:0\n"),
    )
    assert is_breached_password(password) is False


def test_breach_check_fails_open_when_service_is_down(monkeypatch):
    import httpx

    def boom(url, **kwargs):
        raise httpx.ConnectError("offline")

    monkeypatch.setattr("app.core.password_policy.httpx.get", boom)
    assert is_breached_password("a-long-test-password-1") is False


def test_registration_blocks_breached_password_when_enabled(client, monkeypatch):  # noqa: F811
    monkeypatch.setattr(get_settings(), "breached_password_check", True)
    monkeypatch.setattr("app.api.v1.auth.is_breached_password", lambda p: True)

    response = register_user(client)

    assert response.status_code == 422
    assert "breach" in response.json()["error"]["message"].lower()


def test_rate_limit_is_tracked_per_forwarded_client(client, rate_limited, monkeypatch):  # noqa: F811
    """Behind the proxy, different visitors must not share one bucket."""
    monkeypatch.setattr(get_settings(), "trust_proxy_headers", True)

    def attempt(ip):
        return client.post(
            "/api/v1/auth/login",
            data={"username": "x@example.com", "password": "WrongPassword123!"},
            headers={"X-Forwarded-For": ip},
        ).status_code

    assert [attempt("203.0.113.1") for _ in range(4)] == [401, 401, 401, 429]
    # a different visitor is unaffected
    assert attempt("203.0.113.2") == 401


def test_forwarded_header_ignored_unless_trusted(client, rate_limited):  # noqa: F811
    """With trust off, changing the header must not reset the limit."""

    def attempt(ip):
        return client.post(
            "/api/v1/auth/login",
            data={"username": "x@example.com", "password": "WrongPassword123!"},
            headers={"X-Forwarded-For": ip},
        ).status_code

    codes = [attempt(f"198.51.100.{i}") for i in range(5)]
    assert codes[:3] == [401, 401, 401]
    assert codes[3:] == [429, 429]
