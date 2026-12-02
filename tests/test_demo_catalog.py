"""Check the catalog source switch without external network calls."""

import asyncio
from urllib.parse import urlsplit
from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient

import app.services.catalog as catalog_service
from app.main import create_app
from app.repositories.catalog import get_catalog_repository
from app.schemas.catalog import Category
from app.services.providers import google_books, musicbrainz, opentripmap, tmdb
from app.services.providers.config import get_provider_settings
from catalog_api.main import Category as DemoCategory, create_app as create_demo_app
from tests.catalog_fakes import FakeStore


@pytest.fixture
def catalog_source(monkeypatch):
    for provider in (google_books, musicbrainz, opentripmap, tmdb):
        monkeypatch.setattr(provider, "BASE_URL", provider.BASE_URL)
    monkeypatch.setattr(tmdb, "IMAGE_BASE_URL", tmdb.IMAGE_BASE_URL)
    monkeypatch.setattr(musicbrainz, "COVER_ART_URL", musicbrainz.COVER_ART_URL)

    def select(source):
        monkeypatch.setenv("CATALOG_SOURCE", source)
        get_provider_settings.cache_clear()
        catalog_service.get_catalog_service.cache_clear()
        return catalog_service.get_catalog_service()

    yield select
    get_provider_settings.cache_clear()
    catalog_service.get_catalog_service.cache_clear()


def test_external_mode_keeps_the_original_providers(catalog_source):
    providers = catalog_source("external").providers
    try:
        assert [
            type(providers[category]).__name__ for category in Category
        ] == ["TMDBProvider", "GoogleBooksProvider", "MusicBrainzProvider", "OpenTripMapProvider"]
    finally:
        asyncio.run(providers[Category.movies].client.aclose())


def test_demo_mode_serves_local_home_search_and_details(catalog_source, monkeypatch):
    transports = {
        port: httpx.ASGITransport(app=create_demo_app(category))
        for port, category in enumerate(DemoCategory, start=8002)
    }

    requested_paths = set()

    async def send(request):
        assert request.url.host == "127.0.0.1"
        assert request.headers.get("Authorization") in (None, "Bearer demo")
        assert request.url.params.get("key") is None
        assert request.url.params.get("apikey") in (None, "")
        requested_paths.add(request.url.path)
        return await transports[request.url.port].handle_async_request(request)

    client = httpx.AsyncClient(transport=httpx.MockTransport(send))
    monkeypatch.setattr(catalog_service.httpx, "AsyncClient", lambda **kwargs: client)
    monkeypatch.setenv("TMDB_ACCESS_TOKEN", "unused")
    monkeypatch.setenv("GOOGLE_BOOKS_API_KEY", "unused")
    monkeypatch.setenv("OPENTRIPMAP_API_KEY", "unused")
    providers = catalog_source("demo").providers
    assert isinstance(providers[Category.books], google_books.GoogleBooksProvider)

    app = create_app()
    store = FakeStore()
    app.dependency_overrides[get_catalog_repository] = lambda: store
    try:
        with TestClient(app) as test_client:
            home = test_client.get("/api/v1/home")
            assert home.status_code == 200
            sections = {section["category"]: section["items"] for section in home.json()["data"]["sections"]}
            assert set(sections) == {category.value for category in Category}
            assert all(sections.values())
            movie_id = sections["movies"][0]["external_id"]
            release_id = sections["music"][0]["external_id"]
            assert movie_id.isdigit()
            assert str(UUID(release_id)) == release_id
            for path in (f"movies/{movie_id}", f"music/{release_id}"):
                assert test_client.get(f"/api/v1/items/{path}").status_code == 200

            response = test_client.get(
                "/api/v1/items", params={"category": "books", "q": "The Little Prince"}
            )
            assert response.status_code == 200
            book = response.json()["data"][0]
            assert book["title"] == "The Little Prince"
            assert book["provider"] == "google_books"
            cover = urlsplit(book["image_url"])
            assert cover.scheme == "http" and cover.port == 8003
            assert cover.path.startswith("/images/")

            detail = test_client.get(f'/api/v1/items/books/{book["external_id"]}')
            assert detail.status_code == 200
            assert detail.json()["data"]["id"] > 0
            assert detail.json()["data"]["image_url"] == book["image_url"]
            place_id = sections["attractions"][0]["external_id"]
            place = test_client.get(f"/api/v1/items/attractions/{place_id}")
            assert place.status_code == 200
            assert place.json()["data"]["image_url"] == sections["attractions"][0]["image_url"]
            assert {
                "/3/trending/movie/week",
                "/books/v1/volumes",
                "/ws/2/release-group",
                "/0.1/en/places/geoname",
                "/0.1/en/places/radius",
            } <= requested_paths
    finally:
        asyncio.run(client.aclose())
