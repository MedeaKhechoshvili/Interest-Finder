"""TMDB adapter: fetches movies and converts them to the InterestFinder format."""

from typing import Any

from app.schemas.catalog import CatalogItemOut, Category, Provider
from app.services.providers.base import (
    SCAN_LIMIT,
    CatalogProvider,
    ProviderPage,
    as_list,
    clean_text,
    contains_text,
    filter_text,
    filter_year,
    to_float,
    to_int,
    year_of,
)

BASE_URL = "https://api.themoviedb.org/3"
IMAGE_BASE_URL = "https://image.tmdb.org/t/p/w500"
TMDB_PAGE_SIZE = 20  # TMDB always returns 20 results per page.
TMDB_MAX_PAGE = 500  # TMDB rejects page numbers above 500.
MAX_CAST = 5
# a director name like "Nolan" can match several people; the best known are checked
MAX_DIRECTORS = 5
SCAN_PAGES = SCAN_LIMIT // TMDB_PAGE_SIZE


def _certification(raw: dict[str, Any]) -> str | None:
    """US age rating (e.g. "R"), from append_to_response=release_dates."""

    release_dates = raw.get("release_dates") if isinstance(raw.get("release_dates"), dict) else {}
    for country in as_list(release_dates.get("results")):
        if isinstance(country, dict) and country.get("iso_3166_1") == "US":
            for release in as_list(country.get("release_dates")):
                if isinstance(release, dict) and clean_text(release.get("certification")):
                    return clean_text(release.get("certification"))
    return None


def _credits(raw: dict[str, Any]) -> tuple[str | None, list[str]]:
    """Director and top-billed cast, from append_to_response=credits."""

    credits = raw.get("credits") if isinstance(raw.get("credits"), dict) else {}
    director = next(
        (
            clean_text(person.get("name"))
            for person in as_list(credits.get("crew"))
            if isinstance(person, dict) and person.get("job") == "Director"
        ),
        None,
    )
    cast_members = sorted(
        (p for p in as_list(credits.get("cast")) if isinstance(p, dict) and clean_text(p.get("name"))),
        key=lambda p: to_int(p.get("order")) if to_int(p.get("order")) is not None else 999,
    )
    return director, [clean_text(p.get("name")) for p in cast_members[:MAX_CAST]]


def to_catalog_item(raw: dict[str, Any]) -> CatalogItemOut | None:
    """Convert one TMDB movie into a CatalogItemOut, or None if it is unusable."""

    if not isinstance(raw, dict):
        return None
    movie_id = raw.get("id")
    title = clean_text(raw.get("title"))
    if movie_id is None or not title:
        return None

    poster_path = raw.get("poster_path")
    image_url = f"{IMAGE_BASE_URL}{poster_path}" if poster_path else None

    # Detail keys match the MovieDetails table columns.
    genres = [
        genre["name"]
        for genre in as_list(raw.get("genres"))
        if isinstance(genre, dict) and genre.get("name")
    ]
    director, cast = _credits(raw)
    details: dict[str, Any] = {
        "runtime_minutes": to_int(raw.get("runtime")) or None,
        "language": clean_text(raw.get("original_language")),
        "certification": _certification(raw),
        "genres": genres or None,
        "director": director,
        "cast": cast or None,
    }
    details = {key: value for key, value in details.items() if value is not None}

    return CatalogItemOut(
        category=Category.movies,
        provider=Provider.tmdb,
        external_id=str(movie_id),
        title=title,
        description=clean_text(raw.get("overview")),
        image_url=image_url,
        year_or_date=clean_text(raw.get("release_date")),
        source_rating=to_float(raw.get("vote_average")),
        source_rating_count=to_int(raw.get("vote_count")),
        details=details or None,
    )


def _matches(raw: Any, query: str | None, genre_id: int | None, year: str | None) -> bool:
    """Check one movie from a TMDB list against the keyword, genre, and year."""

    if not isinstance(raw, dict):
        return False
    if year and year_of(raw.get("release_date")) != year:
        return False
    if genre_id is not None and genre_id not in as_list(raw.get("genre_ids")):
        return False
    if query and not (
        contains_text(raw.get("title"), query) or contains_text(raw.get("original_title"), query)
    ):
        return False
    return True


def _page_of(raws: list[Any], page: int, page_size: int) -> tuple[list[CatalogItemOut], int]:
    """Convert a complete list of matches and return one page of it with the total."""

    items = [item for item in map(to_catalog_item, raws) if item is not None]
    start = (page - 1) * page_size
    return items[start : start + page_size], len(items)


class TMDBProvider(CatalogProvider):
    """Movie provider backed by The Movie Database (TMDB) API."""

    category = Category.movies
    provider = Provider.tmdb
    name = "TMDB"

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.settings.tmdb_access_token}"}

    def __init__(self, client, settings) -> None:
        super().__init__(client, settings)
        self._genres: dict[str, int] | None = None

    async def _genre_id(self, genre: str) -> int | None:
        """TMDB filters genres by id, so the name is looked up in its genre list."""

        if self._genres is None:
            data = await self._get_json(f"{BASE_URL}/genre/movie/list", headers=self._headers())
            genres: dict[str, int] = {}
            for entry in self.results_list(data, "genres"):
                if not isinstance(entry, dict):
                    continue
                name = clean_text(entry.get("name"))
                if name and isinstance(entry.get("id"), int):
                    genres[name.casefold()] = entry["id"]
            self._genres = genres
        return self._genres.get(genre.casefold())

    async def search(
        self, query: str | None, page: int, page_size: int, filters: dict[str, Any]
    ) -> ProviderPage:
        """Search movies with the keyword, director, genre, and year filters.

        TMDB's keyword search only understands the year, and its discover list
        cannot take a keyword. So a director search reads the director's own
        film list, and a keyword with a genre checks the keyword matches.
        """

        query = query.strip() if query and query.strip() else None
        director = filter_text(filters, "director")
        genre = filter_text(filters, "genre")
        year = filter_year(filters)
        genre_id = None
        if genre:
            genre_id = await self._genre_id(genre)
            if genre_id is None:
                return ProviderPage(items=[], total=0)
        if director:
            return await self._search_director(director, query, genre_id, year, page, page_size)
        if query and genre_id is not None:
            return await self._search_keyword_in_genre(query, genre_id, year, page, page_size)
        return await self._search_list(query, genre_id, year, page, page_size)

    async def _search_director(
        self,
        director: str,
        query: str | None,
        genre_id: int | None,
        year: str | None,
        page: int,
        page_size: int,
    ) -> ProviderPage:
        """Find people by name, then filter the movies they directed."""

        data = await self._get_json(
            f"{BASE_URL}/search/person",
            params={"query": director, "include_adult": "false"},
            headers=self._headers(),
        )
        people = [
            person
            for person in self.results_list(data, "results")
            if isinstance(person, dict)
            and person.get("id") is not None
            and contains_text(person.get("name"), director)
        ]
        # directors come first, so an actor with the same name does not push them out
        people.sort(key=lambda person: person.get("known_for_department") != "Directing")
        notice = None
        if len(people) > MAX_DIRECTORS:
            notice = (
                f'Director was checked for the {MAX_DIRECTORS} best-known people '
                f'named "{director}". Use a fuller name to narrow it down.'
            )

        movies: dict[Any, dict[str, Any]] = {}
        for person in people[:MAX_DIRECTORS]:
            credits = await self._get_json(
                f"{BASE_URL}/person/{person['id']}/movie_credits", headers=self._headers()
            )
            for raw in self.results_list(credits, "crew"):
                if _matches(raw, query, genre_id, year) and raw.get("job") == "Director":
                    movies.setdefault(raw.get("id"), raw)

        ordered = sorted(movies.values(), key=lambda raw: -(to_float(raw.get("popularity")) or 0))
        items, total = _page_of(ordered, page, page_size)
        return ProviderPage(items=items, total=total, notice=notice)

    async def _search_keyword_in_genre(
        self, query: str, genre_id: int, year: str | None, page: int, page_size: int
    ) -> ProviderPage:
        """Keyword search results carry genre ids, so the genre is checked on them."""

        params: dict[str, Any] = {"query": query, "include_adult": "false"}
        if year:
            params["primary_release_year"] = year
        raws: list[Any] = []
        total_pages = 0
        for tmdb_page in range(1, SCAN_PAGES + 1):
            data = await self._get_json(
                f"{BASE_URL}/search/movie", params={**params, "page": tmdb_page}, headers=self._headers()
            )
            raws.extend(self.results_list(data, "results"))
            total_pages = to_int(data.get("total_pages")) or 0
            if tmdb_page >= total_pages:
                break

        matches = [raw for raw in raws if _matches(raw, None, genre_id, year)]
        notice = None
        if total_pages > SCAN_PAGES:
            notice = (
                f"Genre was checked on the first {SCAN_LIMIT} movies that match "
                "the keyword. Add a year or a more specific keyword to see more."
            )
        items, total = _page_of(matches, page, page_size)
        return ProviderPage(items=items, total=total, notice=notice)

    async def _search_list(
        self, query: str | None, genre_id: int | None, year: str | None, page: int, page_size: int
    ) -> ProviderPage:
        """Search movies, or list popular movies when no query is given.

        TMDB pages are always 20 results, but InterestFinder lets the client pick
        page_size (1-50). This works out which TMDB pages hold the requested
        items, fetches them, and slices out exactly the right ones.
        Example: page=2, page_size=30 means items 30-59, which live on TMDB
        pages 2 and 3, starting 10 items into page 2.
        """

        start = (page - 1) * page_size
        end = start + page_size
        first_tmdb_page = start // TMDB_PAGE_SIZE + 1
        last_tmdb_page = min((end - 1) // TMDB_PAGE_SIZE + 1, TMDB_MAX_PAGE)

        if query:
            url = f"{BASE_URL}/search/movie"
            params: dict[str, Any] = {"query": query, "include_adult": "false"}
        else:
            url = f"{BASE_URL}/discover/movie"
            params = {"sort_by": "popularity.desc", "include_adult": "false"}
            if genre_id is not None:
                params["with_genres"] = genre_id
        if year:
            params["primary_release_year"] = year

        raw_results: list[Any] = []
        total = 0
        for tmdb_page in range(first_tmdb_page, last_tmdb_page + 1):
            data = await self._get_json(
                url, params={**params, "page": tmdb_page}, headers=self._headers()
            )
            raw_results.extend(self.results_list(data, "results"))
            total = to_int(data.get("total_results")) or 0
            if tmdb_page >= (to_int(data.get("total_pages")) or 0):
                break

        offset = start - (first_tmdb_page - 1) * TMDB_PAGE_SIZE
        page_results = raw_results[offset : offset + page_size]
        items = [item for item in map(to_catalog_item, page_results) if item is not None]
        reachable_total = min(total, TMDB_PAGE_SIZE * TMDB_MAX_PAGE)
        return ProviderPage(items=items, total=reachable_total)

    async def get_details(self, external_id: str) -> CatalogItemOut:
        """Return one movie by its TMDB id."""

        if not external_id.isdigit():
            raise self.not_found()
        data = await self._get_json(
            f"{BASE_URL}/movie/{external_id}",
            params={"append_to_response": "credits,release_dates"},
            headers=self._headers(),
        )
        item = to_catalog_item(data)
        if item is None:
            raise self.invalid_response("TMDB returned an incomplete movie.")
        return item

    async def featured(self, limit: int) -> list[CatalogItemOut]:
        """Return this week's trending movies for the home page."""

        data = await self._get_json(f"{BASE_URL}/trending/movie/week", headers=self._headers())
        results = self.results_list(data, "results")
        items = [item for item in map(to_catalog_item, results) if item is not None]
        return items[:limit]
