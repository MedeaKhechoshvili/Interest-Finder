"""Category filters on GET /items, through the demo catalog and the live adapters."""

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

import app.services.catalog as catalog_service
from app.main import create_app
from app.repositories.catalog import get_catalog_repository
from app.services.providers import google_books, musicbrainz, opentripmap, tmdb
from app.services.providers.config import get_provider_settings
from app.services.providers.google_books import GoogleBooksProvider
from app.services.providers.musicbrainz import MusicBrainzProvider, build_query as music_query
from app.services.providers.tmdb import TMDBProvider
from catalog_api.main import Category as DemoCategory, create_app as create_demo_app
from tests.catalog_fakes import FakeStore
from tests.provider_helpers import run_provider


@pytest.fixture
def demo_client(monkeypatch):
    # every provider request goes to the bundled demo catalog
    for provider in (google_books, musicbrainz, opentripmap, tmdb):
        monkeypatch.setattr(provider, "BASE_URL", provider.BASE_URL)
    monkeypatch.setattr(tmdb, "IMAGE_BASE_URL", tmdb.IMAGE_BASE_URL)
    monkeypatch.setattr(musicbrainz, "COVER_ART_URL", musicbrainz.COVER_ART_URL)
    transports = {
        port: httpx.ASGITransport(app=create_demo_app(category))
        for port, category in enumerate(DemoCategory, start=8002)
    }

    async def send(request):
        return await transports[request.url.port].handle_async_request(request)

    client = httpx.AsyncClient(transport=httpx.MockTransport(send))
    monkeypatch.setattr(catalog_service.httpx, "AsyncClient", lambda **kwargs: client)
    monkeypatch.setenv("CATALOG_SOURCE", "demo")
    get_provider_settings.cache_clear()
    catalog_service.get_catalog_service.cache_clear()

    app = create_app()
    app.dependency_overrides[get_catalog_repository] = lambda: FakeStore()
    with TestClient(app) as test_client:
        yield test_client
    asyncio.run(client.aclose())
    get_provider_settings.cache_clear()
    catalog_service.get_catalog_service.cache_clear()


def search(client, **params):
    response = client.get("/api/v1/items", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def titles(body):
    return sorted(item["title"] for item in body["data"])


def test_movie_director_year_and_genre_combine_with_and(demo_client):
    nolan = search(demo_client, category="movies", director="nolan")
    assert titles(nolan) == ["Inception", "Interstellar", "Oppenheimer", "The Dark Knight"]

    combined = search(
        demo_client, category="movies", director="NOLAN", year=2010, genre="science fiction"
    )
    assert titles(combined) == ["Inception"]
    assert combined["meta"]["total"] == 1

    # every filter must match, so a wrong year leaves nothing
    assert search(demo_client, category="movies", director="nolan", year=2011)["data"] == []


def test_movie_genre_matches_whole_values_with_and_without_a_keyword(demo_client):
    science_fiction = search(demo_client, category="movies", genre="Science Fiction", page_size=50)
    assert science_fiction["meta"]["total"] == 17
    assert all("Science Fiction" in item["details"]["genres"] for item in science_fiction["data"])

    # "fiction" is only part of a genre, so it is not a match
    assert search(demo_client, category="movies", genre="fiction")["meta"]["total"] == 0

    dune = search(demo_client, category="movies", q="dune", genre="adventure")
    assert titles(dune) == ["Dune", "Dune: Part Two"]


def test_book_author_year_and_genre(demo_client):
    body = search(demo_client, category="books", author="tolkien", year=1954, subject="FANTASY")
    assert titles(body) == ["The Fellowship of the Ring", "The Two Towers"]
    assert body["meta"]["total"] == 2
    assert body["meta"]["notice"] is None

    fiction = search(demo_client, category="books", subject="fiction")
    assert fiction["meta"]["total"] == 1


def test_music_artist_year_and_genre(demo_client):
    body = search(demo_client, category="music", artist="radio", year=1997, genre="art rock")
    assert titles(body) == ["OK Computer"]
    assert search(demo_client, category="music", artist="radiohead", genre="rock")["data"] == []


def test_attraction_city_accepts_part_of_a_name(demo_client):
    body = search(demo_client, category="attractions", city="tbilisi")
    assert body["meta"]["total"] == 6
    assert {item["details"]["city"] for item in body["data"]} == {"Tbilisi"}
    assert search(demo_client, category="attractions", city="Diego")["meta"]["total"] == 2


def test_filters_apply_before_pagination(demo_client):
    pages = [
        search(demo_client, category="music", artist="radiohead", genre="art rock", page=page, page_size=2)
        for page in (1, 2, 3)
    ]
    assert [body["meta"]["total"] for body in pages] == [5, 5, 5]
    assert [body["meta"]["has_next"] for body in pages] == [True, True, False]
    seen = [item["title"] for body in pages for item in body["data"]]
    assert len(seen) == len(set(seen)) == 5

    # arrival is on page 2 without filters, and the filter still finds it on page 1
    assert "Arrival" not in titles(search(demo_client, category="movies"))
    late = search(demo_client, category="movies", director="villeneuve", genre="drama")
    assert titles(late) == ["Arrival"]
    assert late["meta"]["page"] == 1 and late["meta"]["total"] == 1


def test_tmdb_director_reads_the_directors_films():
    requests = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request.url.path)
        if request.url.path == "/3/genre/movie/list":
            return httpx.Response(200, json={"genres": [{"id": 878, "name": "Science Fiction"}]})
        if request.url.path == "/3/search/person":
            assert request.url.params["query"] == "nolan"
            return httpx.Response(
                200,
                json={
                    "results": [
                        {"id": 1, "name": "Nolan Gould", "known_for_department": "Acting"},
                        {"id": 2, "name": "Christopher Nolan", "known_for_department": "Directing"},
                        {"id": 3, "name": "Someone Else", "known_for_department": "Directing"},
                    ]
                },
            )
        crew = {
            "/3/person/2/movie_credits": [
                {"id": 10, "title": "Inception", "release_date": "2010-07-15", "genre_ids": [878], "job": "Director", "popularity": 5},
                {"id": 11, "title": "Interstellar", "release_date": "2014-11-05", "genre_ids": [878], "job": "Director", "popularity": 9},
                {"id": 12, "title": "Batman Begins", "release_date": "2005-06-10", "genre_ids": [28], "job": "Writer", "popularity": 7},
            ],
        }.get(request.url.path, [])
        return httpx.Response(200, json={"crew": crew})

    page = run_provider(
        TMDBProvider,
        handler,
        lambda provider: provider.search(None, 1, 1, {"director": "nolan", "genre": "science fiction"}),
    )

    # the actor named nolan is checked after the director, and other names are skipped
    assert requests.index("/3/person/2/movie_credits") < requests.index("/3/person/1/movie_credits")
    assert "/3/person/3/movie_credits" not in requests
    assert [item.title for item in page.items] == ["Interstellar"]
    assert page.total == 2
    assert page.notice is None


def test_tmdb_director_explains_when_many_people_match():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/3/search/person":
            people = [{"id": number, "name": f"Sam Lee {number}"} for number in range(1, 8)]
            return httpx.Response(200, json={"results": people})
        return httpx.Response(200, json={"crew": []})

    page = run_provider(TMDBProvider, handler, lambda provider: provider.search(None, 1, 20, {"director": "lee"}))
    assert page.total == 0
    assert "5 best-known people" in page.notice


def test_tmdb_genre_without_keyword_uses_discover():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/3/genre/movie/list":
            return httpx.Response(200, json={"genres": [{"id": 18, "name": "Drama"}]})
        assert request.url.path == "/3/discover/movie"
        assert request.url.params["with_genres"] == "18"
        assert request.url.params["primary_release_year"] == "1999"
        return httpx.Response(200, json={"results": [{"id": 1, "title": "Magnolia"}], "total_results": 1, "total_pages": 1})

    page = run_provider(TMDBProvider, handler, lambda p: p.search(None, 1, 20, {"genre": "drama", "year": 1999}))
    assert [item.title for item in page.items] == ["Magnolia"]


def test_tmdb_unknown_genre_returns_no_movies():
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/3/genre/movie/list"
        return httpx.Response(200, json={"genres": [{"id": 18, "name": "Drama"}]})

    page = run_provider(TMDBProvider, handler, lambda p: p.search("dune", 1, 20, {"genre": "sci"}))
    assert page.items == [] and page.total == 0


def test_tmdb_keyword_with_genre_checks_the_keyword_matches():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/3/genre/movie/list":
            return httpx.Response(200, json={"genres": [{"id": 18, "name": "Drama"}]})
        assert request.url.path == "/3/search/movie"
        page = int(request.url.params["page"])
        results = [{"id": page * 100 + n, "title": f"Love {page}-{n}", "genre_ids": [18] if n % 2 else [35]} for n in range(20)]
        return httpx.Response(200, json={"results": results, "total_pages": 40})

    page = run_provider(TMDBProvider, handler, lambda p: p.search("love", 2, 30, {"genre": "drama"}))
    # 10 pages of 20 are checked, and half of them are dramas
    assert page.total == 100
    assert len(page.items) == 30
    assert "first 200 movies" in page.notice


def test_google_books_year_is_checked_before_paging():
    def handler(request: httpx.Request) -> httpx.Response:
        start = int(request.url.params["startIndex"])
        count = int(request.url.params["maxResults"])
        volumes = [
            {"id": f"v{n}", "volumeInfo": {"title": f"Book {n}", "publishedDate": "1954-07-29" if n % 3 == 0 else "1960"}}
            for n in range(start, min(start + count, 90))
        ]
        return httpx.Response(200, json={"totalItems": 90, "items": volumes})

    page = run_provider(GoogleBooksProvider, handler, lambda p: p.search(None, 2, 20, {"author": "tolkien", "year": 1954}))
    assert page.total == 30
    assert [item.title for item in page.items][:2] == ["Book 60", "Book 63"]
    assert len(page.items) == 10
    assert page.notice is None


def test_google_books_year_explains_when_matches_are_cut_off():
    def handler(request: httpx.Request) -> httpx.Response:
        start = int(request.url.params["startIndex"])
        count = int(request.url.params["maxResults"])
        volumes = [{"id": f"v{n}", "volumeInfo": {"title": f"Book {n}", "publishedDate": "2001"}} for n in range(start, start + count)]
        return httpx.Response(200, json={"totalItems": 5000, "items": volumes})

    page = run_provider(GoogleBooksProvider, handler, lambda p: p.search("space", 1, 20, {"year": 2001}))
    assert page.total == 200
    assert "first 200 books" in page.notice


def test_musicbrainz_query_includes_year_and_genre():
    query = music_query("computer", {"artist": 'Radio"head', "year": 1997, "genre": "art rock"})
    assert query == '(computer) AND artist:"Radiohead" AND firstreleasedate:1997 AND tag:"art rock"'


def test_musicbrainz_explains_when_a_genre_matched_only_by_word():
    def handler(request: httpx.Request) -> httpx.Response:
        assert 'tag:"Rock"' in request.url.params["query"]
        groups = [
            {"id": "11111111-1111-1111-1111-111111111111", "title": "Loud", "tags": [{"name": "rock", "count": 3}]},
            {"id": "22222222-2222-2222-2222-222222222222", "title": "Arty", "tags": [{"name": "art rock", "count": 3}]},
        ]
        return httpx.Response(200, json={"count": 2, "release-groups": groups})

    page = run_provider(MusicBrainzProvider, handler, lambda p: p.search(None, 1, 20, {"genre": "Rock"}))
    assert page.total == 2
    assert 'exactly "Rock"' in page.notice


def test_google_books_genre_notice_stays_quiet_when_every_book_matches():
    def handler(request: httpx.Request) -> httpx.Response:
        volumes = [{"id": "a", "volumeInfo": {"title": "Dune", "categories": ["Fiction"]}}]
        return httpx.Response(200, json={"totalItems": 1, "items": volumes})

    page = run_provider(GoogleBooksProvider, handler, lambda p: p.search(None, 1, 20, {"subject": "fiction"}))
    assert page.notice is None
