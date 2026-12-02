"""Content-based recommendations built from one user's saved items and ratings.

Every item the user saved or reviewed is a "source". Its interest weight comes
from the rating when there is one (5 stars = 3, 4 stars = 2, 1-3 stars = 0),
otherwise from being saved or completed (1). Each catalog candidate in the same
category is compared with each source on real metadata fields: the same
creator earns 3 points, a shared genre or attraction type 2 points, and a shared
attraction city 1 point. Only the strongest field counts for a source and
candidate pair, and that is multiplied by the source's weight. A candidate's
score is the sum over distinct sources, and its reason comes from the single
largest contribution. Sharing a category alone earns nothing.
"""

import logging
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from typing import Any

from app.core.errors import AppError
from app.schemas.catalog import CatalogItemOut, Category

logger = logging.getLogger(__name__)

MAX_RECOMMENDATIONS = 4
UNRATED_INTEREST = 1
POOL_PAGE_SIZE = 50
# the demo catalog has at most 148 items in a category, so this covers all of it
MAX_POOL_PER_CATEGORY = 500
POOL_CACHE_SECONDS = 600

CATEGORY_ORDER = [Category.movies, Category.books, Category.music, Category.attractions]


@dataclass(frozen=True)
class MatchRule:
    """One metadata field that can link two items in the same category."""

    field: str
    points: int
    kind: str


# strongest rule first, so the first shared field is the best one
MATCH_RULES: dict[Category, list[MatchRule]] = {
    Category.movies: [MatchRule("director", 3, "director"), MatchRule("genres", 2, "genre")],
    Category.books: [MatchRule("authors", 3, "creator"), MatchRule("categories", 2, "genre")],
    Category.music: [MatchRule("artist", 3, "creator"), MatchRule("genres", 2, "genre")],
    Category.attractions: [
        MatchRule("attraction_type", 2, "type"),
        MatchRule("city", 1, "city"),
    ],
}


def interest_weight(rating: int | None) -> int:
    """An explicit rating always wins over the saved or completed status."""

    if rating is None:
        return UNRATED_INTEREST
    if rating >= 5:
        return 3
    if rating == 4:
        return 2
    return 0


def normalize(text: str) -> str:
    return " ".join(text.split()).casefold()


def field_values(value: Any) -> dict[str, str]:
    """Map each normalized value to how it should be shown, skipping blanks."""

    raw = value if isinstance(value, list) else [value]
    values: dict[str, str] = {}
    for entry in raw:
        if not isinstance(entry, str):
            continue
        key = normalize(entry)
        if key and key not in values:
            values[key] = " ".join(entry.split())
    return values


def item_key(category: Category | str, external_id: str) -> tuple[str, str]:
    """The catalog identity used everywhere here: category plus provider id."""

    return (getattr(category, "value", category), external_id)


@dataclass
class Source:
    """One item from the user's own activity."""

    item: CatalogItemOut
    weight: int
    order: int

    def values(self, rule: MatchRule) -> dict[str, str]:
        return field_values((self.item.details or {}).get(rule.field))


@dataclass
class Recommendation:
    item: CatalogItemOut
    score: int
    reason: str
    best: tuple[int, int, int] = field(default=(0, 0, 0))


def best_match(source: Source, candidate: CatalogItemOut) -> tuple[MatchRule, str] | None:
    """The strongest field the two items share, with the shared value."""

    details = candidate.details or {}
    for rule in MATCH_RULES.get(candidate.category, []):
        candidate_values = field_values(details.get(rule.field))
        for key, shown in source.values(rule).items():
            if key in candidate_values:
                return rule, shown
    return None


def reason_for(rule: MatchRule, value: str, source: Source) -> str:
    if rule.kind == "creator":
        return f"More by {value}"
    if rule.kind == "director":
        return f"Also directed by {value}"
    if rule.kind == "city":
        return f"Also in {value}, like {source.item.title}"
    return f"{value}, like {source.item.title}"


def score_candidates(
    sources: Iterable[Source],
    candidates: Iterable[CatalogItemOut],
    excluded: set[tuple[str, str]],
) -> list[Recommendation]:
    """Score every unseen candidate and return those with a positive score, ranked."""

    useful = [source for source in sources if source.weight > 0]
    seen: set[tuple[str, str]] = set()
    results: list[Recommendation] = []

    for candidate in candidates:
        key = item_key(candidate.category, candidate.external_id)
        if key in excluded or key in seen:
            continue
        seen.add(key)

        recommendation: Recommendation | None = None
        for source in useful:
            if source.item.category != candidate.category:
                continue
            match = best_match(source, candidate)
            if match is None:
                continue
            rule, value = match
            contribution = rule.points * source.weight
            if recommendation is None:
                recommendation = Recommendation(candidate, 0, "")
            recommendation.score += contribution
            # bigger contribution wins, then the more specific field, then the earlier source
            strength = (contribution, rule.points, -source.order)
            if strength > recommendation.best:
                recommendation.best = strength
                recommendation.reason = reason_for(rule, value, source)

        if recommendation is not None and recommendation.score > 0:
            results.append(recommendation)

    results.sort(key=rank_key)
    return results


def rank_key(recommendation: Recommendation) -> tuple[Any, ...]:
    """Highest score first, with a stable order for ties."""

    item = recommendation.item
    return (
        -recommendation.score,
        CATEGORY_ORDER.index(item.category),
        item.title.casefold(),
        item.external_id,
    )


def pick_with_variety(ranked: list[Recommendation], limit: int = MAX_RECOMMENDATIONS) -> list[Recommendation]:
    """Take the best match from each category first, then fill by score."""

    picked: list[Recommendation] = []
    covered: set[Category] = set()
    for recommendation in ranked:
        if len(picked) == limit:
            break
        if recommendation.item.category not in covered:
            covered.add(recommendation.item.category)
            picked.append(recommendation)

    for recommendation in ranked:
        if len(picked) == limit:
            break
        if not any(chosen is recommendation for chosen in picked):
            picked.append(recommendation)

    picked.sort(key=rank_key)
    return picked


class CatalogPool:
    """Every catalog item the recommender may suggest, cached for a few minutes.

    Items come from the same catalog service that Discover uses, page by page,
    so items far past the first Discover page are included too.
    """

    def __init__(self, cache_seconds: int = POOL_CACHE_SECONDS, clock: Callable[[], float] = time.monotonic) -> None:
        self.cache_seconds = cache_seconds
        self._clock = clock
        self._items: dict[Category, list[CatalogItemOut]] | None = None
        self._loaded_at = 0.0

    async def load(self, service: Any) -> dict[Category, list[CatalogItemOut]]:
        now = self._clock()
        if self._items is not None and now - self._loaded_at < self.cache_seconds:
            return self._items

        pool: dict[Category, list[CatalogItemOut]] = {}
        errors: list[AppError] = []
        for category in service.providers:
            try:
                pool[category] = await self._load_category(service, category)
            except AppError as error:
                logger.warning(
                    "recommendation pool skipped category=%s code=%s", category.value, error.code
                )
                errors.append(error)
                pool[category] = []

        if errors and len(errors) == len(service.providers):
            raise errors[0]
        if not errors:  # a pool with a missing category is not reused
            self._items = pool
            self._loaded_at = now
        return pool

    @staticmethod
    async def _load_category(service: Any, category: Category) -> list[CatalogItemOut]:
        items: list[CatalogItemOut] = []
        page = 1
        while len(items) < MAX_POOL_PER_CATEGORY:
            batch, meta = await service.search(None, category, page, POOL_PAGE_SIZE, {})
            items.extend(batch)
            if not batch or not meta.has_next:
                break
            page += 1
        return items[:MAX_POOL_PER_CATEGORY]


catalog_pool = CatalogPool()


def get_catalog_pool() -> CatalogPool:
    """FastAPI dependency, so tests can use their own pool."""

    return catalog_pool
