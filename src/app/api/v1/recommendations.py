"""Personalized recommendations for the signed in user."""

from dataclasses import dataclass

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.dependencies import CurrentUser
from app.models.catalog_item import CatalogItem
from app.models.database import SessionDep
from app.models.review import Review
from app.models.saved_item import SavedItem
from app.repositories.catalog import CatalogRepository
from app.schemas.catalog import CatalogItemOut, Category, Provider
from app.schemas.recommendation import (
    RecommendationOut,
    RecommendationsData,
    RecommendationsResponse,
)
from app.services.catalog import CatalogService, get_catalog_service
from app.services.recommendations import (
    CatalogPool,
    Source,
    get_catalog_pool,
    interest_weight,
    item_key,
    pick_with_variety,
    score_candidates,
)

router = APIRouter(
    prefix="/recommendations",
    tags=["recommendations"],
)


@dataclass
class Activity:
    """Everything one user did with one catalog item."""

    row: CatalogItem
    rating: int | None = None


def load_activity(session: Session, user_id: int) -> list[Activity]:
    """Saved records and reviews for this user only, one entry per catalog item."""

    activity: dict[int, Activity] = {}

    saved_items = session.scalars(
        select(SavedItem)
        .options(joinedload(SavedItem.catalog_item))
        .where(SavedItem.user_id == user_id)
    ).all()
    for saved_item in saved_items:
        activity.setdefault(saved_item.item_id, Activity(saved_item.catalog_item))

    reviews = session.scalars(
        select(Review)
        .options(joinedload(Review.catalog_item))
        .where(Review.user_id == user_id)
    ).all()
    for review in reviews:
        entry = activity.setdefault(review.item_id, Activity(review.catalog_item))
        entry.rating = review.rating

    # catalog ids give the sources a stable order
    return [activity[item_id] for item_id in sorted(activity)]


def plain(value) -> str:
    return getattr(value, "value", value)


@router.get(
    "/",
    response_model=RecommendationsResponse,
    summary="Get recommendations for the current user",
)
async def get_recommendations(
    request: Request,
    current_user: CurrentUser,
    session: SessionDep,
    service: CatalogService = Depends(get_catalog_service),
    pool: CatalogPool = Depends(get_catalog_pool),
) -> RecommendationsResponse:
    """Suggest up to four catalog items similar to what this user saved or rated.

    Items the user already saved, completed, or reviewed are never suggested.
    """

    activity = load_activity(session, current_user.id)
    if not activity:
        return RecommendationsResponse(
            data=RecommendationsData(items=[], has_activity=False),
            request_id=request.state.request_id,
        )

    catalog = await pool.load(service)
    candidates = [item for category in catalog for item in catalog[category]]
    by_key = {item_key(item.category, item.external_id): item for item in candidates}
    repository = CatalogRepository(session)

    sources: list[Source] = []
    excluded: set[tuple[str, str]] = set()
    for order, entry in enumerate(activity):
        category = Category(plain(entry.row.category))
        key = item_key(category, entry.row.external_id)
        excluded.add(key)
        # the catalog copy has the fullest metadata; the stored copy is the fallback
        item: CatalogItemOut | None = by_key.get(key) or repository.get(
            category, Provider(plain(entry.row.provider)), entry.row.external_id
        )
        if item is not None:
            sources.append(Source(item=item, weight=interest_weight(entry.rating), order=order))

    ranked = score_candidates(sources, candidates, excluded)
    chosen = pick_with_variety(ranked)
    # the cards show what members thought of each suggestion
    rated = repository.add_community([choice.item for choice in chosen])
    items = [
        RecommendationOut(item=item, reason=choice.reason, score=choice.score)
        for choice, item in zip(chosen, rated)
    ]
    return RecommendationsResponse(
        data=RecommendationsData(items=items, has_activity=True),
        request_id=request.state.request_id,
    )
