
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { BookOpen, Film, MapPin, Music } from "lucide-react";

import { apiRequest } from "@/lib/api";
import ItemListStatus from "@/components/item-list-status";
import ReviewPanel, {
  type ReviewEligibility,
} from "@/components/reviews/review-panel";
import type { Review } from "@/components/reviews/types";
import type { CatalogCategory } from "@/lib/saved-items";
import { useSavedItem } from "@/lib/use-saved-item";

import { categoryLabel } from "@/lib/catalog";
import { getDetailReturn } from "@/lib/detail-return";

import {
  Card,
  CardContent,
  CardHeader,
} from "@/components/ui/card";

import "./item-detail.css";

type CatalogItem = {
  id: number | null;
  category: CatalogCategory;
  provider: string;
  external_id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  year_or_date: string | null;
  source_rating: number | null;
  source_rating_count: number | null;
  community_rating: number | null;
  community_review_count: number;
  details: Record<string, unknown> | null;
};

type ItemResponse = {
  data: CatalogItem;
  request_id: string;
};

type SessionResponse = {
  user: {
    id: number;
  } | null;
};

// Format additional item information
function formatDetail(value: unknown): string | null {
  if (
    typeof value === "string" ||
    typeof value === "number"
  ) {
    return String(value);
  }

  if (Array.isArray(value)) {
    const values = value.filter(
      (v) =>
        typeof v === "string" ||
        typeof v === "number"
    );

    return values.length ? values.join(", ") : null;
  }

  return null;
}

// Images at least this much wider than tall sit above the text
const WIDE_IMAGE_RATIO = 1.25;

const placeholderIcons: Record<CatalogCategory, typeof Film> = {
  movies: Film,
  books: BookOpen,
  music: Music,
  attractions: MapPin,
};

// One line under the title, built from fields the item already has
function metadataLine(item: CatalogItem): string {
  const details = item.details ?? {};
  const year = item.year_or_date ? item.year_or_date.slice(0, 4) : "";
  const parts: Record<CatalogCategory, unknown[]> = {
    movies: [details.director, year],
    books: [details.authors, year],
    music: [details.artist, year],
    attractions: [details.city, details.attraction_type],
  };

  return parts[item.category]
    .map((part) => formatDetail(part))
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

// a coordinate is usable when it is a real number inside its range
function coordinate(value: unknown, limit: number): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

// a google maps search for the landmark: name and city, then coordinates, then the name
function googleMapsUrl(item: CatalogItem): string {
  const details = item.details ?? {};
  const city = formatDetail(details.city)?.trim();
  const latitude = coordinate(details.latitude, 90);
  const longitude = coordinate(details.longitude, 180);
  let query = item.title;
  if (city) {
    query = `${item.title}, ${city}`;
  } else if (latitude !== null && longitude !== null) {
    query = `${latitude},${longitude}`;
  }
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);
}

// the address with the city shown once, or null when it is only the city
function streetAddress(address: string, city: string | undefined): string | null {
  const text = address.trim();
  if (!city) {
    return text || null;
  }
  const lowerCity = city.toLowerCase();
  if (text.toLowerCase() === lowerCity) {
    return null;
  }
  if (text.toLowerCase().endsWith(lowerCity)) {
    const rest = text.slice(0, text.length - city.length);
    const trimmed = rest.replace(/,\s*$/, "");
    if (trimmed !== rest && trimmed.toLowerCase().includes(lowerCity)) {
      return trimmed;
    }
  }
  return text;
}

// Turn a key such as runtime_minutes into "Runtime minutes"
function detailLabel(key: string): string {
  const words = key.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Display proper provider names
function getProviderName(provider: string): string {
  const names: Record<string, string> = {
    musicbrainz: "MusicBrainz",
    tmdb: "TMDB",
    google_books: "Google Books",
    opentripmap: "OpenTripMap",
  };

  return names[provider] ?? provider;
}

// Format ratings to two decimal places
function formatRating(
  rating: number | null,
  provider: string
): string {
  if (rating === null) {
    return "Not rated";
  }

  const value = rating.toFixed(2);

  if (provider === "tmdb") {
    return `${value}/10`;
  }

  return value;
}

// a postmark with the city as real text and two short wavy cancel lines
function Postmark({ city }: { city: string }) {
  return (
    <span className="item-detail-postmark">
      <svg
        className="item-detail-postmark-lines"
        viewBox="0 0 36 14"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M1 4 q4.375 -3 8.75 0 t8.75 0 t8.75 0 t8.75 0" />
        <path d="M1 10 q4.375 -3 8.75 0 t8.75 0 t8.75 0 t8.75 0" />
      </svg>
      <span className="item-detail-postmark-city">{city}</span>
    </span>
  );
}

// book covers get a hardcover frame, attraction photos become a postcard
function ArtworkFrame({
  item,
  orientation,
  children,
}: {
  item: CatalogItem;
  orientation: "portrait" | "landscape" | null;
  children: ReactNode;
}) {
  if (item.category === "books") {
    return <span className="item-detail-cover">{children}</span>;
  }
  if (item.category === "attractions") {
    const city = formatDetail(item.details?.city)?.trim();
    // the title is already the page heading, so the card only carries the postmark
    return (
      <figure
        className="item-detail-postcard"
        data-orientation={orientation ?? undefined}
      >
        {children}
        {city ? (
          <figcaption className="item-detail-postcard-caption">
            <Postmark city={city} />
          </figcaption>
        ) : null}
      </figure>
    );
  }
  return <>{children}</>;
}

export default function ItemDetailPage() {
  const params = useParams<{
    category: string;
    externalId: string;
  }>();

  // the back link follows where the item was opened from, even after a refresh
  const searchParams = useSearchParams();
  const back = getDetailReturn(searchParams, {
    category: params.category,
    external_id: params.externalId,
  });

  // Item information
  const [item, setItem] = useState<CatalogItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [imageFailed, setImageFailed] = useState(false);
  const [imageSize, setImageSize] = useState<{
    src: string;
    ratio: number;
    width: number;
  } | null>(null);

  // Current user information
  const [currentUserId, setCurrentUserId] = useState<
    number | null
  >(null);

  const [sessionLoading, setSessionLoading] = useState(true);

  const signedIn = sessionLoading ? null : currentUserId !== null;

  // ratings from the review list, so the summary follows new, edited and deleted reviews
  const [liveRatings, setLiveRatings] = useState<{
    itemId: number;
    ratings: number[];
  } | null>(null);
  const itemId = item?.id ?? null;
  const handleReviewsChange = useCallback(
    function (reviews: Review[]) {
      if (itemId !== null) {
        setLiveRatings({
          itemId: itemId,
          ratings: reviews.map(function (review) {
            return review.rating;
          }),
        });
      }
    },
    [itemId],
  );

  // Current user's saved record for this item
  const saved = useSavedItem(
    item
      ? {
          itemId: item.id,
          category: item.category,
          externalId: item.external_id,
        }
      : null,
    signedIn === true,
  );

  // Links to #reviews land on the review section once it has rendered
  const reviewsReady =
    item !== null && signedIn !== null && !(signedIn && saved.loading);
  const scrolledToReviews = useRef(false);

  useEffect(() => {
    if (!reviewsReady || scrolledToReviews.current) return;
    if (window.location.hash !== "#reviews") return;

    scrolledToReviews.current = true;
    document.getElementById("reviews")?.scrollIntoView({ block: "start" });
  }, [reviewsReady]);

  // Fetch item details from FastAPI
  useEffect(() => {
    let active = true;

    async function loadItem() {
      setLoading(true);
      setError("");
      setItem(null);
      setImageFailed(false);

      try {
        const result = (await apiRequest(
          `/items/${encodeURIComponent(
            params.category
          )}/${encodeURIComponent(params.externalId)}`
        )) as ItemResponse;

        if (active) {
          setItem(result.data);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load item."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadItem();

    return () => {
      active = false;
    };
  }, [params.category, params.externalId]);

  // Fetch current login session
  useEffect(() => {
    let active = true;

    async function loadUser() {
      try {
        const response = await fetch("/api/auth/session", {
          credentials: "same-origin",
          cache: "no-store",
        });

        if (response.status === 401) {
          if (active) setCurrentUserId(null);
          return;
        }

        if (!response.ok) {
          throw new Error("Could not check login session.");
        }

        const result =
          (await response.json()) as SessionResponse;

        if (active) {
          setCurrentUserId(
            typeof result.user?.id === "number"
              ? result.user.id
              : null
          );
        }
      } catch {
        if (active) {
          setCurrentUserId(null);
        }
      } finally {
        if (active) {
          setSessionLoading(false);
        }
      }
    }

    loadUser();

    return () => {
      active = false;
    };
  }, []);

  // Loading state
  if (loading) {
    return (
      <main className="p-8 text-center">
        Loading item...
      </main>
    );
  }

  // Error state
  if (error) {
    return (
      <main className="mx-auto max-w-3xl p-8 text-center">
        <p role="alert" className="mb-4 text-red-600">
          {error}
        </p>

        <Link href={back.href} className="underline">
          {back.label}
        </Link>
      </main>
    );
  }

  // Missing item
  if (!item) {
    return (
      <main className="p-8 text-center">
        Item not found.
      </main>
    );
  }

  let eligibility: ReviewEligibility = "checking";

  if (saved.savedItem) {
    eligibility = saved.savedItem.status;
  } else if (saved.known) {
    eligibility = "unsaved";
  } else if (saved.error) {
    eligibility = "unknown";
  }

  // Format category-specific information
  const details = Object.entries(item.details ?? {})
    .map(
      ([key, value]) =>
        [key, formatDetail(value)] as const
    )
    .filter(
      (entry): entry is readonly [string, string] =>
        entry[1] !== null
    );

  if (item.year_or_date) {
    details.unshift(["date", item.year_or_date]);
  }

  // attractions show the city once and a map link below the address or city
  let mapLink: ReactNode = null;
  let mapAnchor: string | null = null;
  if (item.category === "attractions") {
    const city = formatDetail(item.details?.city)?.trim();
    const index = details.findIndex(([key]) => key === "address");
    if (index !== -1) {
      const address = streetAddress(details[index][1], city);
      if (address) {
        details[index] = ["address", address];
      } else {
        details.splice(index, 1);
      }
    }

    // latitude and longitude stay separate in the data but share one row
    const latitudeIndex = details.findIndex(([key]) => key === "latitude");
    const longitudeIndex = details.findIndex(([key]) => key === "longitude");
    if (
      latitudeIndex !== -1 &&
      longitudeIndex !== -1 &&
      details[latitudeIndex][1].trim() &&
      details[longitudeIndex][1].trim()
    ) {
      details[latitudeIndex] = [
        "coordinates",
        `${details[latitudeIndex][1]}, ${details[longitudeIndex][1]}`,
      ];
      details.splice(longitudeIndex, 1);
    }

    // the link goes under the address, or under the city when there is none
    if (details.some(([key]) => key === "address")) {
      mapAnchor = "address";
    } else if (city && details.some(([key]) => key === "city")) {
      mapAnchor = "city";
    }
    mapLink = (
      <a
        className="item-detail-map-link"
        href={googleMapsUrl(item)}
        target="_blank"
        rel="noopener noreferrer"
      >
        View on Google Maps <span aria-hidden="true">↗</span>
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }

  const meta = metadataLine(item);
  const hasImage = Boolean(item.image_url) && !imageFailed;

  // The real image proportions decide the layout once the image loads
  const loadedSize =
    hasImage && imageSize?.src === item.image_url ? imageSize : null;
  const ratio = loadedSize ? loadedSize.ratio : null;

  // attraction photos are postcards in their own two-column layout
  const isPostcard = item.category === "attractions";
  const orientation =
    ratio === null ? null : ratio >= 1 ? "landscape" : "portrait";
  // landscape postcards keep ratings below both columns, portraits keep them on the right
  const ratingsBelow = isPostcard && orientation !== "portrait";

  let layout = "beside";

  if (hasImage && ratio === null) {
    layout = "loading";
  } else if (isPostcard && hasImage) {
    layout = "postcard";
  } else if (ratio !== null && ratio >= WIDE_IMAGE_RATIO) {
    layout = "wide";
  }

  const PlaceholderIcon = placeholderIcons[item.category];
  let communityRating = item.community_rating;
  let communityReviewCount = item.community_review_count;
  if (liveRatings !== null && liveRatings.itemId === item.id) {
    communityReviewCount = liveRatings.ratings.length;
    communityRating =
      communityReviewCount > 0
        ? liveRatings.ratings.reduce(function (sum, rating) {
            return sum + rating;
          }, 0) / communityReviewCount
        : null;
  }
  const hasCommunityRating =
    communityRating !== null && communityReviewCount > 0;

  const ratingsSection = (
    <section>
      <h2 className="item-detail-section-title">Ratings</h2>
      <ul className="item-detail-ratings">
        {item.source_rating !== null ? (
          <li>
            <strong>{getProviderName(item.provider)} rating:</strong>{" "}
            {formatRating(item.source_rating, item.provider)}
            {item.source_rating_count
              ? ` (${item.source_rating_count.toLocaleString("en-US")} ratings)`
              : ""}
          </li>
        ) : null}
        <li>
          {hasCommunityRating && communityRating !== null ? (
            <>
              <strong>InterestFinder community:</strong>{" "}
              {communityRating.toFixed(2)}/5 from{" "}
              {communityReviewCount}{" "}
              {communityReviewCount === 1 ? "review" : "reviews"}
            </>
          ) : item.source_rating !== null ? (
            "No community ratings yet."
          ) : (
            "No ratings yet."
          )}
        </li>
      </ul>
    </section>
  );

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8">
      {/* Back navigation */}
      <Link
        href={back.href}
        className="mb-6 inline-block underline"
      >
        ← {back.label}
      </Link>

      {/* Item information card */}
      <Card className="w-full min-w-0">
        <CardHeader className="item-detail-header">
          <div className="item-detail-heading">
            <p className="item-detail-eyebrow">
              {categoryLabel(item.category)}
            </p>

            <h1 className="item-detail-title">{item.title}</h1>

            {meta ? <p className="item-detail-meta">{meta}</p> : null}
          </div>

          {/* Sivan's Save Button, then the list status */}
          <div
            className="item-detail-actions
              [&_button]:rounded-md
              [&_button]:bg-primary
              [&_button]:px-4
              [&_button]:py-2
              [&_button]:text-primary-foreground
              [&_button]:hover:opacity-90
              [&_button]:disabled:opacity-60
              [&_button]:focus-visible:outline-2
              [&_button]:focus-visible:outline-offset-2
              [&_button]:focus-visible:outline-ring
              [&_p]:mt-2
              [&_p]:text-sm
              [&_p]:text-muted-foreground"
          >
            <ItemListStatus
              key={`${item.category}-${item.external_id}`}
              itemId={item.id}
              category={item.category}
              externalId={item.external_id}
              signedIn={signedIn}
              saved={saved}
            />
          </div>
        </CardHeader>

        <CardContent>
          <div
            className="item-detail-body"
            data-layout={layout}
            data-orientation={
              isPostcard && orientation ? orientation : undefined
            }
          >
            {/* Item artwork, shown whole at its own proportions */}
            <div
              className="item-detail-media"
              style={
                loadedSize
                  ? ({
                      "--image-ratio": loadedSize.ratio,
                      "--image-width": loadedSize.width + "px",
                    } as CSSProperties)
                  : undefined
              }
            >
              {hasImage && item.image_url ? (
                <ArtworkFrame item={item} orientation={orientation}>
                  <img
                    src={item.image_url}
                    alt={item.title}
                    onLoad={(event) => {
                      const image = event.currentTarget;

                      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
                        setImageSize({
                          src: image.getAttribute("src") ?? "",
                          ratio: image.naturalWidth / image.naturalHeight,
                          width: image.naturalWidth,
                        });
                      }
                    }}
                    onError={() => setImageFailed(true)}
                  />
                </ArtworkFrame>
              ) : (
                <div className="item-detail-placeholder">
                  <PlaceholderIcon aria-hidden="true" />
                  <span>No image available</span>
                </div>
              )}
            </div>

            {/* Main item details */}
            <div className="item-detail-info">
              <section>
                <h2 className="item-detail-section-title">Description</h2>
                <p className="item-detail-description">
                  {item.description || "No description available."}
                </p>
              </section>

              {isPostcard ? null : ratingsSection}

              {(details.length > 0 || mapLink) && (
                <section>
                  <h2 className="item-detail-section-title">Details</h2>
                  <dl className="item-detail-facts">
                    {details.map(([key, value]) => (
                      <div key={key}>
                        <dt>{detailLabel(key)}</dt>
                        <dd>{value}</dd>
                        {key === mapAnchor ? <dd>{mapLink}</dd> : null}
                      </div>
                    ))}
                    {mapLink && mapAnchor === null ? (
                      <div>
                        <dt>Map</dt>
                        <dd>{mapLink}</dd>
                      </div>
                    ) : null}
                  </dl>
                </section>
              )}

              {isPostcard && !ratingsBelow ? ratingsSection : null}
            </div>
          </div>

          {ratingsBelow ? (
            <div className="item-detail-below">{ratingsSection}</div>
          ) : null}
        </CardContent>
      </Card>

      {/* Yousuf's ReviewPanel */}
      <div id="reviews" className="mt-8 scroll-mt-6">
        {item.id !== null ? (
          sessionLoading ? (
            <p>Checking login status...</p>
          ) : (
            <ReviewPanel
              key={item.id}
              itemId={item.id}
              currentUserId={currentUserId}
              eligibility={
                currentUserId !== null ? eligibility : undefined
              }
              onReviewsChange={handleReviewsChange}
            />
          )
        ) : (
          <p className="text-sm text-muted-foreground">
            Reviews are currently unavailable for this item.
          </p>
        )}
      </div>
    </main>
  );
}
