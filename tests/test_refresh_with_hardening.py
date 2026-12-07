"""The session refresh endpoint must keep working alongside the new protections."""

from tests.test_auth import client, login_user, register_user  # noqa: F401


def test_refresh_still_works_with_pepper_and_rate_limit_code(client):  # noqa: F811
    register_user(client)
    token = login_user(client).json()["access_token"]

    response = client.post(
        "/api/v1/auth/refresh", headers={"Authorization": f"Bearer {token}"}
    )

    assert response.status_code == 200
    assert response.json()["token_type"] == "bearer"

    me = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {response.json()['access_token']}"},
    )
    assert me.status_code == 200
