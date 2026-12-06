"""Tests for renewing sign-in tokens and showing reviewer names."""

from datetime import datetime, timedelta, timezone

import jwt

from app.core.auth import create_access_token, decode_access_token
from app.core.database import get_db
from app.core.settings import get_settings
from app.main import app
from app.models.catalog_item import CatalogItem, Category, Provider
from app.schemas.review import public_name
from tests.test_auth import client, register_and_login, response_data  # noqa: F401


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def refresh(client, token):
    return client.post("/api/v1/auth/refresh", headers=auth(token))


def add_catalog_item(external_id="refresh-movie-001"):
    """Store one catalog item directly and return its id."""
    session_generator = app.dependency_overrides[get_db]()
    session = next(session_generator)
    try:
        item = CatalogItem(
            category=Category.MOVIES,
            provider=Provider.TMDB,
            external_id=external_id,
            title="Refresh Test Movie",
        )
        session.add(item)
        session.commit()
        return item.id
    finally:
        session.close()
        try:
            next(session_generator)
        except StopIteration:
            pass


def test_refresh_gives_a_new_token_that_keeps_the_login_time(client):
    token = register_and_login(client, "refresh@example.com")
    old = decode_access_token(token)

    response = refresh(client, token)

    assert response.status_code == 200
    body = response_data(response)
    assert body["token_type"] == "bearer"
    new = decode_access_token(body["access_token"])
    assert new["sub"] == old["sub"]
    assert new["auth_time"] == old["auth_time"]
    assert new["exp"] >= old["exp"]
    me = client.get("/api/v1/auth/me", headers=auth(body["access_token"]))
    assert me.status_code == 200
    assert response_data(me)["email"] == "refresh@example.com"


def test_refresh_needs_a_valid_token(client):
    assert client.post("/api/v1/auth/refresh").status_code == 401
    assert refresh(client, "not-a-valid-token").status_code == 401


def test_refresh_stops_after_the_maximum_session_length(client):
    token = register_and_login(client, "long-session@example.com")
    user_id = int(decode_access_token(token)["sub"])
    hours = get_settings().session_max_hours + 1
    started = int((datetime.now(timezone.utc) - timedelta(hours=hours)).timestamp())

    response = refresh(client, create_access_token(user_id, started))

    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Your session has ended. Please log in again."


def test_refresh_rejects_tokens_without_a_login_time(client):
    token = register_and_login(client, "old-token@example.com")
    settings = get_settings()
    payload = {
        "sub": decode_access_token(token)["sub"],
        "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
    }
    old_style = jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)

    assert refresh(client, old_style).status_code == 401


def test_public_name_shows_first_name_and_last_initial():
    assert public_name("Medea Khechoshvili") == "Medea K."
    assert public_name("  ana maria lopez ") == "ana L."
    assert public_name("Cher") == "Cher"
    assert public_name("   ") == "Reviewer"
    assert public_name(None) == "Reviewer"


def test_reviews_include_the_reviewer_name_but_not_the_full_name(client):
    token = register_and_login(client, "named-reviewer@example.com")
    item_id = add_catalog_item()

    saved = client.post("/api/v1/saved-items/", json={"item_id": item_id}, headers=auth(token))
    assert saved.status_code == 201
    completed = client.patch(
        f"/api/v1/saved-items/{response_data(saved)['id']}",
        json={"status": "completed"},
        headers=auth(token),
    )
    assert completed.status_code == 200

    created = client.post(
        "/api/v1/reviews/",
        json={"item_id": item_id, "rating": 4, "review_text": "Good"},
        headers=auth(token),
    )
    assert created.status_code == 201
    review_id = response_data(created)["id"]
    updated = client.patch(f"/api/v1/reviews/{review_id}", json={"rating": 5}, headers=auth(token))
    listed = client.get("/api/v1/reviews/", params={"item_id": item_id})
    single = client.get(f"/api/v1/reviews/{review_id}")

    for body in [response_data(created), response_data(updated), listed.json()[0], response_data(single)]:
        assert body["reviewer_name"] == "Test S."
        assert "Student" not in str(body)
        assert "named-reviewer@example.com" not in str(body)
