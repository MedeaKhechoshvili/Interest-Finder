
"""Schemas for user registration and public user information."""

import re

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.password_policy import MIN_PASSWORD_LENGTH, password_problem


class UserRegister(BaseModel):
    """Validate information submitted during registration."""

    full_name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)
    terms_accepted: bool

    @field_validator("full_name", "email")
    @classmethod
    def strip_whitespace(cls, value: str) -> str:
        return value.strip()

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address")
        return value.lower()

    @field_validator("full_name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        if len(value) < 2:
            raise ValueError("Name must contain at least 2 characters")
        return value

    @model_validator(mode="after")
    def validate_password_strength(self) -> "UserRegister":
        problem = password_problem(self.password, self.email)
        if problem:
            raise ValueError(problem)
        return self

    @field_validator("terms_accepted")
    @classmethod
    def require_terms_acceptance(cls, value: bool) -> bool:
        if not value:
            raise ValueError("You must accept the terms")
        return value


class UserPublic(BaseModel):
    """User information that is safe to return to clients."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: str
    is_active: bool


class TokenResponse(BaseModel):
    access_token: str
    token_type: str
