"""Shared building blocks for every catalog provider adapter."""

import logging
import re
from abc import ABC, abstractmethod
from typing import Any

import httpx
from pydantic import BaseModel

from app.core.errors import AppError
from app.schemas.catalog import CatalogItemOut, Category, Provider
from app.services.providers.config import ProviderSettings

# httpx logs every request URL at INFO level. Some provider URLs contain API keys
# (Google Books and OpenTripMap send them as query parameters), so keep those
# log lines out of the application logs.
logging.getLogger("httpx").setLevel(logging.WARNING)

PROVIDER_TIMEOUT = "PROVIDER_TIMEOUT"
PROVIDER_UNAVAILABLE = "PROVIDER_UNAVAILABLE"
PROVIDER_INVALID_RESPONSE = "PROVIDER_INVALID_RESPONSE"
ITEM_NOT_FOUND = "ITEM_NOT_FOUND"

_HTML_TAG = re.compile(r"<[^>]+>")

# filters a provider cannot apply itself are checked on at most this many matches
SCAN_LIMIT = 200


class ProviderPage(BaseModel):
    """One page of normalized results from a single provider."""

    items: list[CatalogItemOut]
    total: int
    # explains when a filter could only be checked on part of the matches
    notice: str | None = None


class CatalogProvider(ABC):
    """Interface that every provider adapter must follow."""

    category: Category
    provider: Provider
    name: str

    def __init__(self, client: httpx.AsyncClient, settings: ProviderSettings) -> None:
        self.client = client
        self.settings = settings

    @abstractmethod
    async def search(
        self, query: str | None, page: int, page_size: int, filters: dict[str, Any]
    ) -> ProviderPage:
        """Return one page of normalized search results."""

    @abstractmethod
    async def get_details(self, external_id: str) -> CatalogItemOut:
        """Return one normalized item, or raise ITEM_NOT_FOUND."""

    async def featured(self, limit: int) -> list[CatalogItemOut]:
        """Return items for the home page. Adapters may override this."""

        page = await self.search(None, 1, limit, {})
        return page.items

    async def fetch_range(
        self, query: str | None, offset: int, limit: int, filters: dict[str, Any]
    ) -> ProviderPage:
        """Return `limit` results starting at position `offset` (0-based).

        Adapters paginate with page and page_size, but combining several
        providers needs arbitrary ranges. A range is covered with at most two
        pages of size `limit`: e.g. offset=3, limit=5 is page 1 (items 0-4)
        plus page 2 (items 5-9), sliced to items 3-7.
        """

        limit = max(limit, 1)
        first_page = offset // limit + 1
        skip = offset - (first_page - 1) * limit
        result = await self.search(query, first_page, limit, filters)
        items = result.items[skip:]
        if skip and result.total > first_page * limit:
            next_result = await self.search(query, first_page + 1, limit, filters)
            items += next_result.items
        return ProviderPage(items=items[:limit], total=result.total, notice=result.notice)

    def results_list(self, data: Any, key: str) -> list[Any]:
        """Return data[key] as a list, or raise a 502 if the response has the wrong shape.

        A missing key means "no results". A key holding something other than a
        list (a string, number, or object) means the provider sent unusable data.
        """

        if not isinstance(data, dict):
            raise self.invalid_response()
        value = data.get(key)
        if value is None:
            return []
        if not isinstance(value, list):
            raise self.invalid_response(f"{self.name} returned results in an unexpected format.")
        return value

    def not_found(self) -> AppError:
        """Build the standard error for an item that does not exist."""

        return AppError(404, ITEM_NOT_FOUND, "The requested item was not found.")

    def invalid_response(self, message: str | None = None) -> AppError:
        """Build the standard error for unusable provider data."""

        return AppError(
            502,
            PROVIDER_INVALID_RESPONSE,
            message or f"{self.name} returned an unreadable response.",
        )

    async def _get_json(
        self,
        url: str,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> Any:
        """GET a URL and return its JSON, converting failures into AppError."""

        try:
            response = await self.client.get(
                url,
                params=params,
                headers=headers,
                timeout=self.settings.provider_timeout_seconds,
            )
        except httpx.TimeoutException as exc:
            raise AppError(502, PROVIDER_TIMEOUT, f"{self.name} did not respond in time.") from exc
        except httpx.HTTPError as exc:
            raise AppError(
                502, PROVIDER_UNAVAILABLE, f"{self.name} could not be reached."
            ) from exc

        if response.status_code == 404:
            raise self.not_found()
        if response.status_code >= 400:
            raise AppError(
                502,
                PROVIDER_UNAVAILABLE,
                f"{self.name} returned an error.",
                details={"status_code": response.status_code},
            )

        try:
            return response.json()
        except ValueError as exc:
            raise self.invalid_response() from exc


def as_list(value: Any) -> list[Any]:
    """Return value if it is a list, otherwise an empty list.

    Used for optional nested fields (genres, authors, tags) so a field with the
    wrong type is ignored instead of breaking the whole item.
    """

    return value if isinstance(value, list) else []


def clean_text(value: Any) -> str | None:
    """Return trimmed text with HTML tags removed, or None for empty values."""

    if not isinstance(value, str):
        return None
    text = _HTML_TAG.sub("", value).strip()
    return text or None


def to_float(value: Any) -> float | None:
    """Convert a provider number to float, or None if it is missing or invalid."""

    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def to_int(value: Any) -> int | None:
    """Convert a provider number to int, or None if it is missing or invalid."""

    try:
        return int(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def filter_text(filters: dict[str, Any], key: str) -> str | None:
    """Return a trimmed text filter, or None when it is missing or blank."""

    value = filters.get(key)
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def filter_year(filters: dict[str, Any]) -> str | None:
    """Return the year filter as four digits, or None when it is not set."""

    year = filter_text(filters, "year")
    return year if year and year.isdigit() and len(year) == 4 else None


def year_of(value: Any) -> str | None:
    """First four characters of a date such as "1999-03-31", when they form a year."""

    if not isinstance(value, str) or len(value) < 4 or not value[:4].isdigit():
        return None
    return value[:4]


def same_text(first: Any, second: Any) -> bool:
    """Case-insensitive equality, used for genres that must match as a whole."""

    return isinstance(first, str) and isinstance(second, str) and (
        first.strip().casefold() == second.strip().casefold()
    )


def contains_text(text: Any, part: str) -> bool:
    """Case-insensitive "contains", used for partial names such as Nolan."""

    return isinstance(text, str) and part.strip().casefold() in text.casefold()


def loose_genre_notice(
    items: list[CatalogItemOut], key: str, genre: str | None, provider_name: str
) -> str | None:
    """Explain when a provider's genre search returned items without that exact genre.

    Some providers match genre words rather than whole genres, so "Rock" can
    also find an album tagged only "Art Rock". The results are kept, and the
    notice tells the user why.
    """

    if not genre:
        return None
    for item in items:
        values = as_list((item.details or {}).get(key))
        if not any(same_text(value, genre) for value in values):
            return (
                f"{provider_name} matches genre words, so some results do not "
                f'list exactly "{genre}" as their genre.'
            )
    return None
