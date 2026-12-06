"""Public home page endpoint."""

import logging

from fastapi import APIRouter, Depends, Request
from sqlalchemy.exc import SQLAlchemyError

from app.repositories.catalog import CatalogRepository, get_catalog_repository
from app.schemas.catalog import HomeData, HomeResponse
from app.services.catalog import CatalogService, get_catalog_service

router = APIRouter(tags=["Home"])
logger = logging.getLogger(__name__)


def with_community_ratings(data: HomeData, repository: CatalogRepository | None) -> HomeData:
    """Add member ratings to the featured items, or leave them out if the database fails."""

    if repository is None:
        return data
    try:
        sections = [
            section.model_copy(update={"items": repository.add_community(section.items)})
            for section in data.sections
        ]
    except SQLAlchemyError:
        logger.warning("home page served without community ratings", exc_info=True)
        return data
    return data.model_copy(update={"sections": sections})


@router.get("/home", response_model=HomeResponse, summary="Get home page content")
async def home(
    request: Request,
    service: CatalogService = Depends(get_catalog_service),
    repository: CatalogRepository = Depends(get_catalog_repository),
) -> HomeResponse:
    """Return featured movies, books, albums, and attractions.

    A section whose provider is unavailable is returned with an empty item list
    so the rest of the page still loads. Items that members reviewed include
    their InterestFinder community rating.
    """

    data = await service.home()
    return HomeResponse(data=with_community_ratings(data, repository), request_id=request.state.request_id)
