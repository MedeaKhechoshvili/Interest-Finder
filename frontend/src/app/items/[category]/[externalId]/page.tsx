
"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { BookOpen, Film, MapPin, Music } from "lucide-react";

import { apiRequest } from "@/lib/api";
import ItemListStatus from "@/components/item-list-status";
import ReviewPanel, {
  type ReviewEligibility,
} from "@/components/reviews/review-panel";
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

  const meta = metadataLine(item);
  const hasImage = Boolean(item.image_url) && !imageFailed;

  // The real image proportions decide the layout once the image loads
  const loadedSize =
    hasImage && imageSize?.src === item.image_url ? imageSize : null;
  const ratio = loadedSize ? loadedSize.ratio : null;

  let layout = "beside";

  if (hasImage && ratio === null) {
    layout = "loading";
  } else if (ratio !== null && ratio >= WIDE_IMAGE_RATIO) {
    layout = "wide";
  }

  const PlaceholderIcon = placeholderIcons[item.category];
  const hasCommunityRating =
    item.community_rating !== null && item.community_review_count > 0;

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
          <div className="item-detail-body" data-layout={layout}>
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
                    {hasCommunityRating && item.community_rating !== null ? (
                      <>
                        <strong>InterestFinder community:</strong>{" "}
                        {item.community_rating.toFixed(2)}/5 from{" "}
                        {item.community_review_count}{" "}
                        {item.community_review_count === 1 ? "review" : "reviews"}
                      </>
                    ) : (
                      "No community ratings yet."
                    )}
                  </li>
                </ul>
              </section>

              {details.length > 0 && (
                <section>
                  <h2 className="item-detail-section-title">Details</h2>
                  <dl className="item-detail-facts">
                    {details.map(([key, value]) => (
                      <div key={key}>
                        <dt>{detailLabel(key)}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
            </div>
          </div>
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
