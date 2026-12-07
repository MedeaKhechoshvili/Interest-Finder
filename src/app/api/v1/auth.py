
"""Registration, login, and current-user endpoints."""

from datetime import datetime, timezone
from typing import Annotated

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.auth import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password_or_dummy,
)
from app.core.database import get_db
from app.core.dependencies import CurrentUser, oauth2_scheme
from app.core.limiter import limiter, login_limit, register_limit
from app.core.password_policy import is_breached_password
from app.core.settings import get_settings
from app.models.user import User
from app.schemas.user import TokenResponse, UserPublic, UserRegister

router = APIRouter(prefix="/auth", tags=["Authentication"])

DatabaseSession = Annotated[Session, Depends(get_db)]


@router.post(
    "/register",
    response_model=UserPublic,
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit(register_limit)
def register_user(
    request: Request,
    user_data: UserRegister,
    db: DatabaseSession,
) -> User:
    """Create a new user account."""

    if not user_data.terms_accepted:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="You must accept the terms",
        )

    if get_settings().breached_password_check and is_breached_password(
        user_data.password
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "This password has appeared in a known data breach. "
                "Please choose a different one"
            ),
        )

    existing_user = db.scalar(
        select(User).where(User.email == user_data.email)
    )

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        )

    now = datetime.now(timezone.utc)

    user = User(
        full_name=user_data.full_name,
        email=user_data.email,
        password_hash=hash_password(user_data.password),
        terms_accepted_at=now,
        is_active=True,
        created_at=now,
        updated_at=now,
    )

    db.add(user)

    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        ) from None

    return user


@router.post("/login", response_model=TokenResponse)
@limiter.limit(login_limit)
def login_user(
    request: Request,
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
    db: DatabaseSession,
) -> dict:
    """Verify credentials and return a JWT access token."""

    email = form_data.username.strip().lower()

    user = db.scalar(select(User).where(User.email == email))

    # always run a password check, even for an unknown email, so response time
    # does not reveal which emails have accounts
    password_ok = verify_password_or_dummy(
        form_data.password,
        user.password_hash if user else None,
    )

    if user is None or not user.is_active or not password_ok:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = create_access_token(user.id)

    return {
        "access_token": token,
        "token_type": "bearer",
    }


@router.post("/refresh", response_model=TokenResponse)
def refresh_token(
    current_user: CurrentUser,
    token: Annotated[str, Depends(oauth2_scheme)],
) -> dict:
    """Give an active user a new token before the current one expires.

    The current token must still be valid. The new token keeps the original
    login time, and sessions older than the maximum length must log in again.
    """

    logged_in_at = decode_access_token(token).get("auth_time")
    max_seconds = get_settings().session_max_hours * 3600
    now = int(datetime.now(timezone.utc).timestamp())

    # older tokens without a login time cannot be renewed
    if type(logged_in_at) is not int or now - logged_in_at > max_seconds:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has ended. Please log in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return {
        "access_token": create_access_token(current_user.id, logged_in_at),
        "token_type": "bearer",
    }


@router.get("/me", response_model=UserPublic)
def read_current_user(current_user: CurrentUser) -> User:
    """Return the authenticated user's public information."""

    return current_user
