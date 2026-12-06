"""Tests for content-based recommendations.

The scoring tests use plain catalog items. The endpoint tests use a temporary
in-memory SQLite database and a fake catalog, so no real provider is called.
"""

import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.main import create_app
from app.models import CatalogItem
from app.schemas.catalog import CatalogItemOut, Category, Provider
from app.services.catalog import CatalogService, get_catalog_service
from app.services.providers.base import CatalogProvider, ProviderPage
from app.services.recommendations import (
    CatalogPool,
    Source,
    get_catalog_pool,
    interest_weight,
    item_key,
    pick_with_variety,
    score_candidates,
)

PROVIDERS = {
    Category.movies: Provider.tmdb,
    Category.books: Provider.google_books,
    Category.music: Provider.musicbrainz,
    Category.attractions: Provider.opentripmap,
}


def item(category: Category, external_id: str, title: str, **details) -> CatalogItemOut:
    return CatalogItemOut(
        category=category,
        provider=PROVIDERS[category],
        external_id=external_id,
        title=title,
        details=details or None,
    )


def source(entry: CatalogItemOut, rating: int | None = None, order: int = 0) -> Source:
    return Source(item=entry, weight=interest_weight(rating), order=order)


MATRIX = item(Category.movies, "matrix", "The Matrix", director="Lana Wachowski", genres=["Science Fiction", "Action"])
OK_COMPUTER = item(Category.music, "ok-computer", "OK Computer", artist="Radiohead", genres=["Alternative Rock", "Art Rock"])


# interest weights


def test_ratings_override_list_status():
    assert interest_weight(5) == 3
    assert interest_weight(4) == 2
    assert interest_weight(None) == 1
    for low in (1, 2, 3):
        assert interest_weight(low) == 0


# scoring and ranking


def test_same_artist_outranks_a_shared_genre():
    kid_a = item(Category.music, "kid-a", "Kid A", artist="Radiohead", genres=["Electronic"])
    rock = item(Category.music, "rock", "Rock Album", artist="Other", genres=["Alternative Rock"])

    ranked = score_candidates([source(OK_COMPUTER)], [rock, kid_a], set())

    assert [entry.item.title for entry in ranked] == ["Kid A", "Rock Album"]
    assert [entry.score for entry in ranked] == [3, 2]
    assert ranked[0].reason == "More by Radiohead"
    assert ranked[1].reason == "Alternative Rock, like OK Computer"


def test_only_the_strongest_field_counts_for_one_source():
    both = item(Category.music, "both", "Both", artist="Radiohead", genres=["Art Rock", "Alternative Rock"])

    ranked = score_candidates([source(OK_COMPUTER, rating=5)], [both], set())

    assert ranked[0].score == 3 * 3


def test_contributions_from_distinct_sources_add_up():
    second = item(Category.music, "bends", "The Bends", artist="Radiohead", genres=["Alternative Rock"])
    candidate = item(Category.music, "in-rainbows", "In Rainbows", artist="Radiohead", genres=["Art Rock"])

    ranked = score_candidates(
        [source(OK_COMPUTER, rating=5, order=0), source(second, order=1)],
        [candidate],
        set(),
    )

    assert ranked[0].score == 3 * 3 + 3 * 1
    assert ranked[0].reason == "More by Radiohead"


def test_a_five_star_rating_outweighs_an_unrated_save():
    loved = item(Category.books, "loved", "Loved Book", authors=["Ursula K. Le Guin"], categories=["Fantasy"])
    saved = item(Category.books, "saved", "Saved Book", authors=["Terry Pratchett"], categories=["Comedy"])
    by_loved = item(Category.books, "c1", "Earthsea", authors=["Ursula K. Le Guin"])
    by_saved = item(Category.books, "c2", "Discworld", authors=["Terry Pratchett"])

    ranked = score_candidates(
        [source(saved, order=0), source(loved, rating=5, order=1)],
        [by_saved, by_loved],
        set(),
    )

    assert [entry.item.title for entry in ranked] == ["Earthsea", "Discworld"]
    assert [entry.score for entry in ranked] == [9, 3]


def test_a_low_rating_gives_no_positive_signal():
    sequel = item(Category.movies, "sequel", "The Matrix Reloaded", director="Lana Wachowski", genres=["Science Fiction"])

    assert score_candidates([source(MATRIX, rating=2)], [sequel], set()) == []
    assert score_candidates([source(MATRIX, rating=3)], [sequel], set()) == []


def test_attraction_type_counts_more_than_the_city():
    louvre = item(Category.attractions, "louvre", "Louvre Museum", city="Paris", attraction_type="Art Museum")
    orsay = item(Category.attractions, "orsay", "Musée d'Orsay", city="Paris", attraction_type="Art Museum")
    eiffel = item(Category.attractions, "eiffel", "Eiffel Tower", city="Paris", attraction_type="Landmark")

    ranked = score_candidates([source(louvre)], [eiffel, orsay], set())

    assert [(entry.item.title, entry.score) for entry in ranked] == [("Musée d'Orsay", 2), ("Eiffel Tower", 1)]
    assert ranked[0].reason == "Art Museum, like Louvre Museum"
    assert ranked[1].reason == "Also in Paris, like Louvre Museum"


def test_values_are_compared_ignoring_case_and_spacing_but_as_whole_values():
    same = item(Category.music, "same", "Same Artist", artist="  radiohead ")
    partial = item(Category.music, "partial", "Partial", artist="Radiohead Tribute Band")

    ranked = score_candidates([source(OK_COMPUTER)], [same, partial], set())

    assert [entry.item.title for entry in ranked] == ["Same Artist"]


def test_missing_and_blank_metadata_is_ignored():
    empty_source = item(Category.movies, "unknown", "Unknown Movie")
    blank_source = item(Category.movies, "blank", "Blank Movie", director="", genres=[None, "  "])
    candidates = [
        item(Category.movies, "no-details", "No Details"),
        item(Category.movies, "blank-too", "Blank Too", director="", genres=["  "]),
    ]

    assert score_candidates([source(empty_source), source(blank_source)], candidates, set()) == []


def test_sharing_only_the_category_is_not_a_match():
    other = item(Category.movies, "other", "Other Movie", director="Someone Else", genres=["Romance"])

    assert score_candidates([source(MATRIX)], [other], set()) == []


def test_matches_never_cross_categories():
    book = item(Category.books, "book", "Sci-fi Book", categories=["Science Fiction"])

    assert score_candidates([source(MATRIX)], [book], set()) == []


def test_known_items_are_excluded_and_duplicates_removed():
    sequel = item(Category.movies, "sequel", "Sequel", genres=["Action"])
    disliked = item(Category.movies, "disliked", "Disliked", genres=["Action"])

    ranked = score_candidates(
        [source(MATRIX)],
        [MATRIX, sequel, sequel, disliked],
        {item_key(Category.movies, "matrix"), item_key(Category.movies, "disliked")},
    )

    assert [entry.item.external_id for entry in ranked] == ["sequel"]


def test_ties_are_ordered_by_title():
    first = item(Category.movies, "b", "Beta", genres=["Action"])
    second = item(Category.movies, "a", "Alpha", genres=["Action"])

    ranked = score_candidates([source(MATRIX)], [first, second], set())

    assert [entry.item.title for entry in ranked] == ["Alpha", "Beta"]


def test_each_interested_category_is_represented_before_filling_by_score():
    movies = [item(Category.movies, f"m{n}", f"Movie {n}", director="Lana Wachowski") for n in range(5)]
    album = item(Category.music, "album", "Album", genres=["Art Rock"])

    ranked = score_candidates([source(MATRIX, rating=5), source(OK_COMPUTER, order=1)], movies + [album], set())
    picked = pick_with_variety(ranked)

    assert len(picked) == 4
    assert [entry.item.category for entry in picked].count(Category.music) == 1
    assert picked[-1].item.title == "Album"


def test_fewer_than_four_results_when_matches_run_out():
    one = item(Category.music, "one", "One", artist="Radiohead")

    assert len(pick_with_variety(score_candidates([source(OK_COMPUTER)], [one], set()))) == 1


# the endpoint, with real users and a temporary database

CATALOG = [
    item(Category.movies, "matrix", "The Matrix", director="Lana Wachowski and Lilly Wachowski", genres=["Science Fiction", "Action"]),
    item(Category.movies, "interstellar", "Interstellar", director="Christopher Nolan", genres=["Science Fiction", "Drama"]),
    item(Category.movies, "notebook", "The Notebook", director="Nick Cassavetes", genres=["Romance"]),
    item(Category.music, "ok-computer", "OK Computer", artist="Radiohead", genres=["Alternative Rock"]),
    item(Category.music, "kid-a", "Kid A", artist="Radiohead", genres=["Electronic"]),
    item(Category.music, "nevermind", "Nevermind", artist="Nirvana", genres=["Grunge"]),
] + [
    # filler so the matches sit well past the first page
    item(Category.music, f"filler-{n}", f"Filler {n}", artist=f"Band {n}", genres=["Polka"])
    for n in range(120)
] + [
    item(Category.music, "amnesiac", "Amnesiac", artist="Radiohead", genres=["Alternative Rock"]),
] + [
    # one director with many films, so movies can outscore every other category
    item(Category.movies, "prisoners", "Prisoners", director="Denis Villeneuve", genres=["Thriller"]),
    item(Category.movies, "arrival", "Arrival", director="Denis Villeneuve", genres=["Thriller"]),
    item(Category.movies, "enemy", "Enemy", director="Denis Villeneuve", genres=["Thriller"]),
    item(Category.movies, "incendies", "Incendies", director="Denis Villeneuve", genres=["Thriller"]),
    item(Category.movies, "sicario", "Sicario", director="Denis Villeneuve", genres=["Thriller"]),
    item(Category.books, "children-of-dune", "Children of Dune", authors=["Frank Herbert"], categories=["Fiction"]),
    item(Category.books, "dune", "Dune", authors=["Frank Herbert"], categories=["Fiction"]),
    item(Category.attractions, "orsay", "Musée d'Orsay", attraction_type="Museum", city="Paris"),
    item(Category.attractions, "pompidou", "Centre Pompidou", attraction_type="Museum", city="Paris"),
]


class ListProvider(CatalogProvider):
    """Serves a fixed list of items, page by page."""

    name = "Fake"

    def __init__(self, category: Category) -> None:
        super().__init__(client=None, settings=None)  # type: ignore[arg-type]
        self.category = category
        self.provider = PROVIDERS[category]
        self.items = [entry for entry in CATALOG if entry.category == category]

    async def search(self, query, page, page_size, filters) -> ProviderPage:
        start = (page - 1) * page_size
        return ProviderPage(items=self.items[start : start + page_size], total=len(self.items))

    async def get_details(self, external_id: str) -> CatalogItemOut:
        return next(entry for entry in self.items if entry.external_id == external_id)


@pytest.fixture
def recommendation_client(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)

    ids = {}
    with Session(engine) as session:
        for entry in CATALOG:
            if entry.external_id.startswith("filler"):
                continue
            row = CatalogItem(
                category=entry.category.value,
                provider=entry.provider.value,
                external_id=entry.external_id,
                title=entry.title,
            )
            session.add(row)
            session.flush()
            ids[entry.external_id] = row.id
        session.commit()

    def test_db():
        with Session(engine) as session:
            yield session

    monkeypatch.setattr("app.main.init_db", lambda: Base.metadata.create_all(engine))
    service = CatalogService({category: ListProvider(category) for category in Category})
    application = create_app()
    application.dependency_overrides[get_db] = test_db
    application.dependency_overrides[get_catalog_service] = lambda: service
    application.dependency_overrides[get_catalog_pool] = lambda: CatalogPool(cache_seconds=0)

    try:
        with TestClient(application) as client:
            yield client, ids
    finally:
        application.dependency_overrides.clear()
        engine.dispose()


def sign_up(client) -> dict[str, str]:
    email = f"{secrets.token_hex(8)}@example.com"
    password = secrets.token_urlsafe(24)
    response = client.post(
        "/api/v1/auth/register",
        json={"full_name": "Recommendation Test", "email": email, "password": password, "terms_accepted": True},
    )
    assert response.status_code == 201, response.text
    login = client.post("/api/v1/auth/login", data={"username": email, "password": password})
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def save(client, headers, item_id: int) -> int:
    response = client.post("/api/v1/saved-items/", json={"item_id": item_id}, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def rate(client, headers, item_id: int, rating: int) -> None:
    saved_id = save(client, headers, item_id)
    done = client.patch(f"/api/v1/saved-items/{saved_id}", json={"status": "completed"}, headers=headers)
    assert done.status_code == 200, done.text
    review = client.post("/api/v1/reviews/", json={"item_id": item_id, "rating": rating}, headers=headers)
    assert review.status_code == 201, review.text


def recommendations(client, headers) -> dict:
    response = client.get("/api/v1/recommendations/", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["data"]


def test_guests_must_sign_in(recommendation_client):
    client, _ = recommendation_client

    assert client.get("/api/v1/recommendations/").status_code == 401


def test_the_contract_marks_the_endpoint_as_protected():
    operation = create_app().openapi()["paths"]["/api/v1/recommendations/"]["get"]

    assert operation["security"]
    assert set(operation["responses"]) >= {"200", "401", "502"}


def test_a_new_account_has_no_activity(recommendation_client):
    client, _ = recommendation_client

    assert recommendations(client, sign_up(client)) == {"items": [], "has_activity": False}


def test_each_account_gets_suggestions_from_its_own_activity(recommendation_client):
    client, ids = recommendation_client
    movie_fan = sign_up(client)
    music_fan = sign_up(client)
    save(client, movie_fan, ids["matrix"])
    rate(client, music_fan, ids["ok-computer"], 5)

    movies = recommendations(client, movie_fan)
    music = recommendations(client, music_fan)

    assert [(entry["item"]["title"], entry["reason"]) for entry in movies["items"]] == [
        ("Interstellar", "Science Fiction, like The Matrix"),
    ]
    assert [entry["item"]["title"] for entry in music["items"]] == ["Amnesiac", "Kid A"]
    assert music["items"][0]["reason"] == "More by Radiohead"
    assert music["items"][0]["score"] == 9


def test_saving_a_suggestion_removes_it(recommendation_client):
    client, ids = recommendation_client
    headers = sign_up(client)
    rate(client, headers, ids["ok-computer"], 5)
    assert "Kid A" in [entry["item"]["title"] for entry in recommendations(client, headers)["items"]]

    save(client, headers, ids["kid-a"])

    titles = [entry["item"]["title"] for entry in recommendations(client, headers)["items"]]
    assert "Kid A" not in titles
    assert "OK Computer" not in titles


def test_a_low_rating_overrides_the_completed_status(recommendation_client):
    client, ids = recommendation_client
    headers = sign_up(client)
    rate(client, headers, ids["matrix"], 2)

    data = recommendations(client, headers)

    assert data == {"items": [], "has_activity": True}


def picks(data: dict) -> list[tuple[str, str, int]]:
    return [(entry["item"]["category"], entry["item"]["title"], entry["score"]) for entry in data["items"]]


def test_every_qualifying_category_keeps_one_spot_even_when_movies_score_higher(recommendation_client):
    client, ids = recommendation_client
    headers = sign_up(client)
    rate(client, headers, ids["prisoners"], 5)
    save(client, headers, ids["children-of-dune"])
    save(client, headers, ids["ok-computer"])
    save(client, headers, ids["orsay"])

    result = picks(recommendations(client, headers))

    # four other villeneuve films score 9, far above the best book, album, and attraction
    assert result == [
        ("movies", "Arrival", 9),
        ("books", "Dune", 3),
        ("music", "Amnesiac", 3),
        ("attractions", "Centre Pompidou", 2),
    ]


def test_partial_coverage_keeps_each_saved_category_then_fills_by_score(recommendation_client):
    client, ids = recommendation_client
    headers = sign_up(client)
    rate(client, headers, ids["prisoners"], 5)
    save(client, headers, ids["ok-computer"])

    result = picks(recommendations(client, headers))

    assert [category for category, _, _ in result] == ["movies", "movies", "movies", "music"]
    assert result[-1] == ("music", "Amnesiac", 3)


def test_only_one_category_can_fill_all_four_spots(recommendation_client):
    client, ids = recommendation_client
    headers = sign_up(client)
    rate(client, headers, ids["prisoners"], 5)

    result = picks(recommendations(client, headers))

    assert [title for _, title, _ in result] == ["Arrival", "Enemy", "Incendies", "Sicario"]


def test_a_category_without_unseen_matches_gives_its_spot_away(recommendation_client):
    client, ids = recommendation_client
    headers = sign_up(client)
    rate(client, headers, ids["prisoners"], 5)
    save(client, headers, ids["ok-computer"])
    # the only matching book and attraction are already saved
    save(client, headers, ids["children-of-dune"])
    save(client, headers, ids["dune"])
    save(client, headers, ids["orsay"])
    save(client, headers, ids["pompidou"])

    result = picks(recommendations(client, headers))

    assert [category for category, _, _ in result] == ["movies", "movies", "movies", "music"]
    assert "Dune" not in [title for _, title, _ in result]


def test_suggestions_carry_the_community_rating(recommendation_client):
    client, ids = recommendation_client
    rate(client, sign_up(client), ids["kid-a"], 4)
    headers = sign_up(client)
    rate(client, headers, ids["ok-computer"], 5)

    items = {entry["item"]["title"]: entry["item"] for entry in recommendations(client, headers)["items"]}

    assert items["Kid A"]["community_rating"] == 4.0
    assert items["Kid A"]["community_review_count"] == 1
    assert items["Amnesiac"]["community_rating"] is None
    assert items["Amnesiac"]["community_review_count"] == 0


def test_home_items_carry_the_community_rating(recommendation_client):
    client, ids = recommendation_client
    rate(client, sign_up(client), ids["ok-computer"], 5)
    rate(client, sign_up(client), ids["ok-computer"], 4)

    response = client.get("/api/v1/home")

    assert response.status_code == 200
    music = next(section for section in response.json()["data"]["sections"] if section["category"] == "music")
    rated = {item["title"]: (item["community_rating"], item["community_review_count"]) for item in music["items"]}
    assert rated["OK Computer"] == (4.5, 2)
    assert all(value == (None, 0) for title, value in rated.items() if title != "OK Computer")
