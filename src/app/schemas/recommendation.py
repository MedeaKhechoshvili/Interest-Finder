"""Response models for personalized recommendations."""

from pydantic import BaseModel

from app.schemas.catalog import CatalogItemOut


class RecommendationOut(BaseModel):
    """One suggested item and the strongest reason it was chosen."""

    item: CatalogItemOut
    reason: str
    score: int


class RecommendationsData(BaseModel):
    """Suggestions for the current user.

    has_activity is false when the user has not saved or reviewed anything yet,
    so the page can tell "nothing to go on" apart from "no matches".
    """

    items: list[RecommendationOut]
    has_activity: bool


class RecommendationsResponse(BaseModel):
    """Response body for GET /api/v1/recommendations/."""

    data: RecommendationsData
    request_id: str
