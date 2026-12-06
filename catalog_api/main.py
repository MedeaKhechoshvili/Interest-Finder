"""Read-only API for the bundled catalog."""

from argparse import ArgumentParser
from enum import Enum
from hashlib import sha256
from math import ceil
import re
from os import getenv
from pathlib import Path
from typing import Annotated, Any
from uuid import NAMESPACE_URL, uuid5

import uvicorn
from fastapi import APIRouter, FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, TypeAdapter


class Category(str, Enum):
    movies = "movies"
    books = "books"
    music = "music"
    attractions = "attractions"


class Provider(str, Enum):
    tmdb = "tmdb"
    google_books = "google_books"
    musicbrainz = "musicbrainz"
    opentripmap = "opentripmap"


PROVIDER_BY_CATEGORY = {
    Category.movies: Provider.tmdb,
    Category.books: Provider.google_books,
    Category.music: Provider.musicbrainz,
    Category.attractions: Provider.opentripmap,
}


class CatalogItem(BaseModel):
    id: int | None = None
    category: Category
    provider: Provider
    external_id: str
    title: str
    description: str | None = None
    image_url: str | None = None
    year_or_date: str | None = None
    source_rating: float | None = None
    source_rating_count: int | None = None
    community_rating: float | None = None
    community_review_count: int = 0
    details: dict[str, Any] | None = None


class CatalogPage(BaseModel):
    items: list[CatalogItem]
    total: int


data_dir = Path(__file__).resolve().parent
public_url = getenv("CATALOG_PUBLIC_URL", "").rstrip("/")

router = APIRouter()
items = TypeAdapter(list[CatalogItem]).validate_json((data_dir / "items.json").read_bytes())
items_by_id = {(item.category, item.external_id): item for item in items}

if len(items_by_id) != len(items):
    raise ValueError("Catalog entries must have unique IDs within their category.")
if any(item.provider != PROVIDER_BY_CATEGORY[item.category] for item in items):
    raise ValueError("A catalog entry has the wrong provider for its category.")


def with_image_url(item: CatalogItem, request: Request) -> CatalogItem:
    if not item.image_url:
        return item
    origin = public_url or str(request.base_url).rstrip("/")
    return item.model_copy(update={"image_url": origin + item.image_url})


def text_values(value: Any) -> list[str]:
    if isinstance(value, list):
        return [str(entry) for entry in value]
    return [str(value)] if value is not None else []


def matches_text(query: str, value: Any) -> bool:
    return any(query.strip().casefold() in entry.casefold() for entry in text_values(value))


@router.get("/health")
def health(request: Request) -> dict[str, str]:
    return {"status": "ok", "category": request.app.state.category.value}


def require_category(request: Request, category: Category) -> None:
    if request.app.state.category != category:
        raise HTTPException(status_code=404, detail="This provider does not serve that category.")


@router.get("/images/{filename}", response_class=FileResponse)
def get_image(request: Request, filename: str) -> FileResponse:
    category = request.app.state.category
    image_path = f"/images/{filename}"
    if not any(item.category == category and item.image_url == image_path for item in items):
        raise HTTPException(status_code=404, detail="The requested image was not found.")
    file = data_dir / "images" / filename
    if not file.is_file():
        raise HTTPException(status_code=404, detail="The requested image was not found.")
    return FileResponse(file)


def matches_exact(value: str, field: Any) -> bool:
    return any(value.strip().casefold() == entry.strip().casefold() for entry in text_values(field))


def find_items(
    category: Category,
    query: str | None = None,
    year: int | None = None,
    filters: dict[str, str | None] | None = None,
    exact: dict[str, str | None] | None = None,
) -> list[CatalogItem]:
    """Search one category: `filters` match part of a name, `exact` match a whole value."""

    results = []
    for item in items:
        if item.category != category:
            continue
        details = item.details or {}
        if year is not None and (item.year_or_date or "")[:4] != str(year):
            continue
        if any(value and not matches_text(value, details.get(key)) for key, value in (filters or {}).items()):
            continue
        if any(value and not matches_exact(value, details.get(key)) for key, value in (exact or {}).items()):
            continue
        searchable = [item.title, item.description or ""]
        for value in details.values():
            searchable.extend(text_values(value))
        if query and not matches_text(query, searchable):
            continue
        results.append(item)
    return results


@router.get("/items/{category}", response_model=CatalogPage)
def search(
    request: Request,
    category: Category,
    q: Annotated[str | None, Query(max_length=200)] = None,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    year: Annotated[int | None, Query(ge=1800, le=2100)] = None,
    director: Annotated[str | None, Query(max_length=100)] = None,
    genre: Annotated[str | None, Query(max_length=100)] = None,
    author: Annotated[str | None, Query(max_length=100)] = None,
    subject: Annotated[str | None, Query(max_length=100)] = None,
    artist: Annotated[str | None, Query(max_length=100)] = None,
    city: Annotated[str | None, Query(max_length=100)] = None,
) -> CatalogPage:
    require_category(request, category)
    filters = {
        Category.movies: {"director": director},
        Category.books: {"authors": author},
        Category.music: {"artist": artist},
        Category.attractions: {"city": city},
    }[category]
    exact = {
        Category.movies: {"genres": genre},
        Category.books: {"categories": subject},
        Category.music: {"genres": genre},
        Category.attractions: {},
    }[category]
    if category == Category.attractions:
        year = None
    results = find_items(category, q, year, filters, exact)
    page = [with_image_url(item, request) for item in results[offset : offset + limit]]
    return CatalogPage(items=page, total=len(results))


@router.get("/featured/{category}", response_model=list[CatalogItem])
def featured(
    request: Request, category: Category, limit: Annotated[int, Query(ge=1, le=50)] = 8
) -> list[CatalogItem]:
    require_category(request, category)
    featured_items = [item for item in items if item.category == category][:limit]
    return [with_image_url(item, request) for item in featured_items]


def find_item(request: Request, category: Category, external_id: str) -> CatalogItem:
    require_category(request, category)
    item = items_by_id.get((category, external_id))
    if item is None:
        raise HTTPException(status_code=404, detail="The requested item was not found.")
    return item


@router.get("/items/{category}/{external_id}", response_model=CatalogItem)
def get_item(request: Request, category: Category, external_id: str) -> CatalogItem:
    return with_image_url(find_item(request, category, external_id), request)

# stable wire ids for the two upstream APIs with typed identifiers
def movie_id(item: CatalogItem) -> int:
    digest = sha256(item.external_id.encode()).digest()
    return 1_000_000_000 + int.from_bytes(digest[:8], "big") % 1_000_000_000


def release_id(item: CatalogItem) -> str:
    return str(uuid5(NAMESPACE_URL, f"https://interestfinder.local/music/{item.external_id}"))


movies_by_id = {movie_id(item): item for item in items if item.category == Category.movies}
releases_by_id = {release_id(item): item for item in items if item.category == Category.music}
if len(movies_by_id) != sum(item.category == Category.movies for item in items):
    raise ValueError("Two demo movies have the same TMDB wire ID.")


# tmdb filters genres and people by id, so both get stable ids here
movie_genres = sorted({genre for item in items if item.category == Category.movies for genre in (item.details or {}).get("genres", [])})
genre_ids = {name: number for number, name in enumerate(movie_genres, start=1)}
movie_directors = sorted({(item.details or {}).get("director") for item in items if item.category == Category.movies} - {None})
director_ids = {name: number for number, name in enumerate(movie_directors, start=1)}


def tmdb_movie(item: CatalogItem) -> dict[str, Any]:
    details = item.details or {}
    return {
        "id": movie_id(item),
        "original_title": item.title,
        "popularity": item.source_rating_count or 0,
        "genre_ids": [genre_ids[name] for name in details.get("genres", [])],
        "title": item.title,
        "overview": item.description,
        "poster_path": item.image_url,
        "release_date": item.year_or_date,
        "vote_average": item.source_rating,
        "vote_count": item.source_rating_count,
        "original_language": details.get("language"),
        "runtime": details.get("runtime_minutes"),
        "genres": [{"name": name} for name in details.get("genres", [])],
        "credits": {
            "crew": [{"job": "Director", "name": details.get("director")}],
            "cast": [{"name": name, "order": order} for order, name in enumerate(details.get("cast", []))],
        },
        "release_dates": {
            "results": [{"iso_3166_1": "US", "release_dates": [{"certification": details.get("certification")}]}]
        },
    }


@router.get("/3/search/movie")
@router.get("/3/discover/movie")
@router.get("/3/trending/movie/week")
def tmdb_movies(
    request: Request,
    query: str | None = None,
    primary_release_year: int | None = None,
    with_genres: int | None = None,
    page: int = Query(1, ge=1),
) -> dict[str, Any]:
    require_category(request, Category.movies)
    genre = next((name for name, number in genre_ids.items() if number == with_genres), None)
    if with_genres is not None and genre is None:
        results = []
    else:
        results = find_items(Category.movies, query, primary_release_year, exact={"genres": genre})
    start = (page - 1) * 20
    return {
        "page": page,
        "results": [tmdb_movie(item) for item in results[start:start + 20]],
        "total_pages": ceil(len(results) / 20),
        "total_results": len(results),
    }


@router.get("/3/genre/movie/list")
def tmdb_genres(request: Request) -> dict[str, Any]:
    require_category(request, Category.movies)
    return {"genres": [{"id": number, "name": name} for name, number in genre_ids.items()]}


@router.get("/3/search/person")
def tmdb_people(request: Request, query: str = "") -> dict[str, Any]:
    require_category(request, Category.movies)
    people = [
        {"id": number, "name": name, "known_for_department": "Directing"}
        for name, number in director_ids.items()
        if query.strip() and matches_text(query, name)
    ]
    return {"page": 1, "results": people, "total_pages": 1, "total_results": len(people)}


@router.get("/3/person/{person_id}/movie_credits")
def tmdb_person_credits(request: Request, person_id: int) -> dict[str, Any]:
    require_category(request, Category.movies)
    name = next((name for name, number in director_ids.items() if number == person_id), None)
    if name is None:
        raise HTTPException(404, "Person not found.")
    directed = [item for item in items if item.category == Category.movies and (item.details or {}).get("director") == name]
    return {"id": person_id, "cast": [], "crew": [{**tmdb_movie(item), "job": "Director"} for item in directed]}


@router.get("/3/movie/{item_id}")
def tmdb_movie_detail(request: Request, item_id: int) -> dict[str, Any]:
    require_category(request, Category.movies)
    item = movies_by_id.get(item_id)
    if item is None:
        raise HTTPException(404, "Movie not found.")
    return tmdb_movie(item)


def google_volume(item: CatalogItem, request: Request) -> dict[str, Any]:
    details = item.details or {}
    image_url = with_image_url(item, request).image_url
    if image_url and image_url.startswith("http://"):
        # URL schemes are case insensitive; keep local images on HTTP.
        image_url = "HTTP://" + image_url.removeprefix("http://")
    isbn = details.get("isbn")
    identifiers = [{"type": f"ISBN_{len(isbn)}", "identifier": isbn}] if isbn else []
    return {
        "kind": "books#volume",
        "id": item.external_id,
        "volumeInfo": {
            "title": item.title,
            "authors": details.get("authors"),
            "publisher": details.get("publisher"),
            "publishedDate": details.get("published_date") or item.year_or_date,
            "description": item.description,
            "pageCount": details.get("page_count"),
            "categories": details.get("categories"),
            "language": details.get("language"),
            "averageRating": item.source_rating,
            "ratingsCount": item.source_rating_count,
            "industryIdentifiers": identifiers,
            "imageLinks": {"thumbnail": image_url},
        },
    }


BOOK_FILTER = re.compile(r'(inauthor|subject):"([^"]+)"', re.IGNORECASE)


@router.get("/books/v1/volumes")
def google_volumes(
    request: Request,
    q: str = "",
    start_index: int = Query(0, alias="startIndex", ge=0),
    max_results: int = Query(20, alias="maxResults", ge=1, le=40),
) -> dict[str, Any]:
    require_category(request, Category.books)
    found = {name.lower(): text for name, text in BOOK_FILTER.findall(q)}
    query = BOOK_FILTER.sub("", q).strip() if q != "subject:fiction" else ""
    results = find_items(
        Category.books,
        query,
        filters={"authors": found.get("inauthor")},
        exact={"categories": found.get("subject")},
    )
    return {
        "kind": "books#volumes",
        "totalItems": len(results),
        "items": [google_volume(item, request) for item in results[start_index:start_index + max_results]],
    }


@router.get("/books/v1/volumes/{volume_id}")
def google_volume_detail(request: Request, volume_id: str) -> dict[str, Any]:
    return google_volume(find_item(request, Category.books, volume_id), request)


def music_release(item: CatalogItem) -> dict[str, Any]:
    details = item.details or {}
    return {
        "id": release_id(item),
        "title": item.title,
        "primary-type": details.get("release_type"),
        "first-release-date": item.year_or_date,
        "artist-credit": [{"name": details.get("artist"), "joinphrase": ""}],
        "genres": [{"name": genre, "count": 1} for genre in details.get("genres", [])],
        "rating": {"value": item.source_rating, "votes-count": item.source_rating_count},
    }


MUSIC_FIELD = re.compile(r'(?:\s+AND\s+)?(?:(artist|tag):"([^"]*)"|(firstreleasedate):(\d{4}))', re.IGNORECASE)
MUSIC_BROWSE_QUERY = "primarytype:album AND tag:pop"


@router.get("/ws/2/release-group")
def music_releases(
    request: Request,
    query: str = "",
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    require_category(request, Category.music)
    if query == MUSIC_BROWSE_QUERY:
        query = ""
    fields = {}
    for text_name, text, date_name, date in MUSIC_FIELD.findall(query):
        fields[(text_name or date_name).lower()] = text or date
    query = MUSIC_FIELD.sub("", query).strip()
    if query.startswith("(") and query.endswith(")"):
        query = query[1:-1]
    year = int(fields["firstreleasedate"]) if "firstreleasedate" in fields else None
    results = find_items(
        Category.music,
        query,
        year,
        filters={"artist": fields.get("artist")},
        exact={"genres": fields.get("tag")},
    )
    return {
        "count": len(results),
        "offset": offset,
        "release-groups": [music_release(item) for item in results[offset:offset + limit]],
    }


@router.get("/ws/2/release-group/{wire_id}")
def music_release_detail(request: Request, wire_id: str) -> dict[str, Any]:
    require_category(request, Category.music)
    item = releases_by_id.get(wire_id)
    if item is None:
        raise HTTPException(404, "Release not found.")
    return music_release(item)


@router.get("/release-group/{wire_id}/front-250", response_class=FileResponse)
def music_cover(request: Request, wire_id: str) -> FileResponse:
    require_category(request, Category.music)
    item = releases_by_id.get(wire_id)
    if item is None or not item.image_url:
        raise HTTPException(404, "Cover not found.")
    return get_image(request, Path(item.image_url).name)


def attraction(item: CatalogItem, request: Request) -> dict[str, Any]:
    details = item.details or {}
    return {
        "xid": item.external_id,
        "name": item.title,
        "kinds": (details.get("attraction_type") or "").replace(" ", "_"),
        "point": {"lat": details.get("latitude"), "lon": details.get("longitude")},
        "address": {"city": details.get("city"), "road": details.get("address")},
        "wikipedia_extracts": {"text": item.description},
        "preview": {"source": with_image_url(item, request).image_url},
    }


# use a representative point to identify each city in the demo catalog
city_points = {"reine": (67.93, 13.09)}
for item in items:
    details = item.details or {}
    if item.category == Category.attractions and details.get("city"):
        lat, lon = details.get("latitude"), details.get("longitude")
        if lat is not None and lon is not None:
            city_points.setdefault(details["city"].casefold(), (lat, lon))


@router.get("/0.1/en/places/geoname")
def attraction_city(request: Request, name: str) -> dict[str, Any]:
    require_category(request, Category.attractions)
    city = name.strip().casefold()
    point = (0.0, 0.0) if city == "all demo locations" else city_points.get(city)
    if point is None and city:
        # like the real lookup, part of a city name finds the closest city
        point = next((spot for key, spot in sorted(city_points.items()) if city in key), None)
    if point is None:
        return {"status": "NOT_FOUND"}
    return {"status": "OK", "name": name, "lat": point[0], "lon": point[1]}


@router.get("/0.1/en/places/autosuggest")
@router.get("/0.1/en/places/radius")
def attraction_results(
    request: Request,
    lat: float,
    lon: float,
    name: str | None = None,
    limit: int = Query(50, ge=1, le=500),
) -> list[dict[str, Any]]:
    require_category(request, Category.attractions)
    results = find_items(Category.attractions, name)
    if (lat, lon) != (0.0, 0.0):
        city = next((key for key, point in city_points.items() if point == (lat, lon)), None)
        results = [item for item in results if (item.details or {}).get("city", "").casefold() == city]
    return [attraction(item, request) for item in results[:limit]]


@router.get("/0.1/en/places/xid/{xid}")
def attraction_detail(request: Request, xid: str) -> dict[str, Any]:
    return attraction(find_item(request, Category.attractions, xid), request)


DEFAULT_PORTS = {
    Category.movies: 8002,
    Category.books: 8003,
    Category.music: 8004,
    Category.attractions: 8005,
}


def create_app(category: Category) -> FastAPI:
    app = FastAPI(title=f"Static Catalog - {category.value.title()}")
    app.state.category = category
    app.include_router(router)
    return app


def main() -> None:
    parser = ArgumentParser(description="Run one local catalog provider.")
    parser.add_argument("category", choices=[category.value for category in Category])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int)
    args = parser.parse_args()
    category = Category(args.category)
    port = args.port if args.port is not None else DEFAULT_PORTS[category]
    uvicorn.run(create_app(category), host=args.host, port=port)


if __name__ == "__main__":
    main()
