"""Settings for the external catalog providers."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class ProviderSettings(BaseSettings):
    """Provider API keys and options, read from environment variables or .env."""

    catalog_source: Literal["external", "demo"] = "external"
    catalog_demo_origin: str = "http://127.0.0.1:{port}"
    catalog_demo_artwork_base: str = "http://127.0.0.1:{port}"
    tmdb_access_token: str = ""
    google_books_api_key: str = ""
    opentripmap_api_key: str = ""
    musicbrainz_user_agent: str = (
        "InterestFinder/0.1 ( https://github.com/patelnathan235/Interest-Finder )"
    )
    provider_timeout_seconds: float = 5.0

    # MusicBrainz allows about one request per second per client.
    musicbrainz_min_interval_seconds: float = 1.0
    musicbrainz_retry_delay_seconds: float = 2.0

    # OpenTripMap searches need a location, so this city is used when none is given.
    default_attractions_city: str = "San Diego"

    # How long GET /home results are reused before the providers are called again.
    home_cache_seconds: int = 600

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )


@lru_cache
def get_provider_settings() -> ProviderSettings:
    """Return one shared ProviderSettings instance."""

    settings = ProviderSettings()
    if settings.catalog_source != "demo":
        return settings

    # choose endpoints before the existing providers are created
    from app.services.providers import google_books, musicbrainz, opentripmap, tmdb

    movie_origin = settings.catalog_demo_origin.format(category="movies", port=8002)
    book_origin = settings.catalog_demo_origin.format(category="books", port=8003)
    music_origin = settings.catalog_demo_origin.format(category="music", port=8004)
    attraction_origin = settings.catalog_demo_origin.format(category="attractions", port=8005)

    tmdb.BASE_URL = f"{movie_origin}/3"
    tmdb.IMAGE_BASE_URL = settings.catalog_demo_artwork_base.format(category="movies", port=8002)
    google_books.BASE_URL = f"{book_origin}/books/v1/volumes"
    musicbrainz.BASE_URL = f"{music_origin}/ws/2"
    music_artwork = settings.catalog_demo_artwork_base.format(category="music", port=8004)
    musicbrainz.COVER_ART_URL = music_artwork + "/release-group/{mbid}/front-250"
    opentripmap.BASE_URL = f"{attraction_origin}/0.1/en/places"

    # local requests do not need credentials or the live music rate limit
    settings.tmdb_access_token = "demo"
    settings.google_books_api_key = ""
    settings.opentripmap_api_key = ""
    settings.musicbrainz_min_interval_seconds = 0
    settings.musicbrainz_retry_delay_seconds = 0
    settings.default_attractions_city = "All demo locations"
    return settings
