from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


def non_null_rating_schema(schema: dict) -> None:
    """Document omission as allowed, but explicit null as invalid."""
    choices = schema.pop("anyOf", [])
    schema.update(next((choice for choice in choices if choice.get("type") == "integer"), {}))
    schema.pop("default", None)


class ReviewCreate(BaseModel):
    item_id: int
    rating: int = Field(ge=1, le=5)
    review_text: str | None = Field(default=None, max_length=2000)


class ReviewUpdate(BaseModel):
    rating: int | None = Field(
        default=None, ge=1, le=5, json_schema_extra=non_null_rating_schema
    )
    review_text: str | None = Field(default=None, max_length=2000)

    @field_validator("rating")
    @classmethod
    def reject_null_rating(cls, value: int | None) -> int:
        # Omitted fields keep their default without running this validator.
        if value is None:
            raise ValueError("Rating cannot be null; omit it to keep the current rating")
        return value


class ReviewRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    item_id: int
    rating: int
    review_text: str | None
    created_at: datetime | None
    updated_at: datetime
    # first name and last initial, so the full name is never shown publicly
    reviewer_name: str = "Reviewer"


def public_name(full_name: str | None) -> str:
    """Return a reviewer label such as "Medea K." from a full name."""
    parts = (full_name or "").split()

    if not parts:
        return "Reviewer"

    if len(parts) == 1:
        return parts[0]

    return f"{parts[0]} {parts[-1][0].upper()}."
