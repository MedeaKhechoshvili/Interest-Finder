"""Google Books adapter: fetches books and converts them to the InterestFinder format."""

from typing import Any

from app.schemas.catalog import CatalogItemOut, Category, Provider
from app.services.providers.base import (
    SCAN_LIMIT,
    CatalogProvider,
    ProviderPage,
    as_list,
    clean_text,
    filter_text,
    filter_year,
    loose_genre_notice,
    to_float,
    to_int,
    year_of,
)

BASE_URL = "https://www.googleapis.com/books/v1/volumes"
GOOGLE_MAX_RESULTS = 40  # Google Books returns at most 40 results per request.
DEFAULT_BROWSE_QUERY = "subject:fiction"


def _https(url: Any) -> str | None:
    """Google often returns http:// image links; browsers block those on https pages."""

    if not isinstance(url, str) or not url:
        return None
    return "https://" + url[len("http://") :] if url.startswith("http://") else url


def to_catalog_item(raw: dict[str, Any]) -> CatalogItemOut | None:
    """Convert one Google Books volume into a CatalogItemOut, or None if unusable."""

    if not isinstance(raw, dict):
        return None
    volume_id = raw.get("id")
    info = raw.get("volumeInfo")
    if not volume_id or not isinstance(info, dict):
        return None
    title = clean_text(info.get("title"))
    if not title:
        return None

    image_links = info.get("imageLinks") if isinstance(info.get("imageLinks"), dict) else {}
    image_url = _https(image_links.get("thumbnail") or image_links.get("smallThumbnail"))

    # Detail keys match the BookDetails table columns.
    authors = [a for a in as_list(info.get("authors")) if isinstance(a, str) and a]
    categories = [c for c in as_list(info.get("categories")) if isinstance(c, str) and c]
    isbns = {
        identifier.get("type"): clean_text(identifier.get("identifier"))
        for identifier in as_list(info.get("industryIdentifiers"))
        if isinstance(identifier, dict)
    }
    details: dict[str, Any] = {
        "authors": authors or None,
        "publisher": clean_text(info.get("publisher")),
        "isbn": isbns.get("ISBN_13") or isbns.get("ISBN_10"),
        "page_count": to_int(info.get("pageCount")) or None,
        "language": clean_text(info.get("language")),
        "published_date": clean_text(info.get("publishedDate")),
        "categories": categories or None,
    }
    details = {key: value for key, value in details.items() if value is not None}

    return CatalogItemOut(
        category=Category.books,
        provider=Provider.google_books,
        external_id=str(volume_id),
        title=title,
        description=clean_text(info.get("description")),
        image_url=image_url,
        year_or_date=clean_text(info.get("publishedDate")),
        source_rating=to_float(info.get("averageRating")),
        source_rating_count=to_int(info.get("ratingsCount")),
        details=details or None,
    )


def build_query(query: str | None, filters: dict[str, Any]) -> str:
    """Combine the search text with Google's special search keywords."""

    parts = [query.strip()] if query and query.strip() else []
    # quotes are removed so a value cannot end the quoted phrase early
    author = (filter_text(filters, "author") or "").replace('"', "")
    subject = (filter_text(filters, "subject") or "").replace('"', "")
    if author:
        parts.append(f'inauthor:"{author}"')
    if subject:
        parts.append(f'subject:"{subject}"')
    return " ".join(parts) or DEFAULT_BROWSE_QUERY


class GoogleBooksProvider(CatalogProvider):
    """Book provider backed by the Google Books API."""

    category = Category.books
    provider = Provider.google_books
    name = "Google Books"

    def _key_params(self) -> dict[str, str]:
        key = self.settings.google_books_api_key
        return {"key": key} if key else {}

    async def _fetch(self, q: str, start: int, count: int) -> tuple[list[Any], int]:
        """Fetch `count` raw volumes from `start`, in requests of at most 40."""

        raw_results: list[Any] = []
        total = 0
        while len(raw_results) < count:
            batch_size = min(GOOGLE_MAX_RESULTS, count - len(raw_results))
            data = await self._get_json(
                BASE_URL,
                params={
                    "q": q,
                    "startIndex": start + len(raw_results),
                    "maxResults": batch_size,
                    "printType": "books",
                    **self._key_params(),
                },
            )
            batch = self.results_list(data, "items")
            total = to_int(data.get("totalItems")) or 0
            raw_results.extend(batch)
            if len(batch) < batch_size:
                break  # No more results available.
        return raw_results, total

    async def search(
        self, query: str | None, page: int, page_size: int, filters: dict[str, Any]
    ) -> ProviderPage:
        """Search books. Requests larger than 40 are split into several calls."""

        q = build_query(query, filters)
        year = filter_year(filters)
        if year:
            return await self._search_year(q, year, page, page_size, filters)

        raw_results, total = await self._fetch(q, (page - 1) * page_size, page_size)
        items = [item for item in map(to_catalog_item, raw_results) if item is not None]
        notice = loose_genre_notice(items, "categories", filter_text(filters, "subject"), self.name)
        return ProviderPage(items=items, total=total, notice=notice)

    async def _search_year(
        self, q: str, year: str, page: int, page_size: int, filters: dict[str, Any]
    ) -> ProviderPage:
        """Google Books has no year filter, so the year is checked on the matches.

        Up to SCAN_LIMIT matches are read and filtered before the page is cut,
        so the total and the page count describe the filtered results.
        """

        raw_results, total = await self._fetch(q, 0, SCAN_LIMIT)
        items = [
            item
            for item in map(to_catalog_item, raw_results)
            if item is not None and year_of(item.year_or_date) == year
        ]
        start = (page - 1) * page_size
        page_items = items[start : start + page_size]
        notices = [loose_genre_notice(page_items, "categories", filter_text(filters, "subject"), self.name)]
        if total > len(raw_results):
            notices.append(
                f"Publication year was checked on the first {SCAN_LIMIT} books that "
                "match your other choices. Add an author or keyword to see more."
            )
        notice = " ".join(text for text in notices if text) or None
        return ProviderPage(items=page_items, total=len(items), notice=notice)

    async def get_details(self, external_id: str) -> CatalogItemOut:
        """Return one book by its Google Books volume id."""

        data = await self._get_json(f"{BASE_URL}/{external_id}", params=self._key_params())
        item = to_catalog_item(data)
        if item is None:
            raise self.invalid_response("Google Books returned an incomplete book.")
        return item
