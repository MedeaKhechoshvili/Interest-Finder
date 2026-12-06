"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import ReviewForm from "./review-form";
import ReviewList from "./review-list";
import { fetchReviews } from "./reviews-api";
import type { Review } from "./types";

// where the signed-in user's saved record stands for this item
export type ReviewEligibility =
    | "checking"
    | "unknown"
    | "unsaved"
    | "planned"
    | "completed";

interface ReviewPanelProps {
    itemId: number; // the local catalog id, not the external id
    currentUserId: number | null; // null for guests
    eligibility?: ReviewEligibility; // left out when the page does not know it
    onReviewsChange?: (reviews: Review[]) => void; // lets the page keep its rating summary in step
}

const eligibilityText: Record<Exclude<ReviewEligibility, "completed">, string> = {
    checking: "Checking whether you can review this item...",
    unknown: "We couldn't check your list, so the review form is hidden for now.",
    unsaved: "Save this item and mark it as completed to write a review.",
    planned: "Mark this item as completed to write a review.",
};

export default function ReviewPanel(props: ReviewPanelProps) {
    const pathname = usePathname();
    const [reviews, setReviews] = useState<Review[] | null>(null);
    const [error, setError] = useState("");

    useEffect(
        function () {
            let cancelled = false;

            fetchReviews(props.itemId)
                .then(function (result) {
                    if (!cancelled) {
                        setReviews(result);
                    }
                })
                .catch(function (err: Error) {
                    if (!cancelled) {
                        setError(err.message);
                    }
                });

            return function () {
                cancelled = true;
            };
        },
        [props.itemId],
    );

    const onReviewsChange = props.onReviewsChange;
    useEffect(
        function () {
            if (reviews !== null && onReviewsChange) {
                onReviewsChange(reviews);
            }
        },
        [reviews, onReviewsChange],
    );

    function handleCreated(review: Review) {
        setReviews(function (previous) {
            return [review, ...(previous ?? [])];
        });
    }

    function handleUpdated(updated: Review) {
        setReviews(function (previous) {
            return (previous ?? []).map(function (review) {
                if (review.id === updated.id) {
                    return updated;
                }
                return review;
            });
        });
    }

    function handleDeleted(reviewId: number) {
        setReviews(function (previous) {
            return (previous ?? []).filter(function (review) {
                return review.id !== reviewId;
            });
        });
    }


    let hasOwnReview = false;
    let shownReviews = reviews;

    if (reviews !== null && props.currentUserId !== null) {
        const own = reviews.filter(function (review) {
            return review.user_id === props.currentUserId;
        });
        const others = reviews.filter(function (review) {
            return review.user_id !== props.currentUserId;
        });

        // the user's own review comes first so its controls are easy to find
        hasOwnReview = own.length > 0;
        shownReviews = [...own, ...others];
    }

    let formArea = null;

    if (reviews !== null) {
        if (props.currentUserId === null) {
            formArea = (
                <p>
                    <Link
                        className="underline"
                        href={"/login?next=" + encodeURIComponent(pathname)}
                    >
                        Log in
                    </Link>{" "}
                    to write a review.
                </p>
            );
        } else if (hasOwnReview) {
            formArea = <p>You have already reviewed this item.</p>;
        } else if (props.eligibility && props.eligibility !== "completed") {
            formArea = (
                <p className="text-sm text-muted-foreground" role="status">
                    {eligibilityText[props.eligibility]}
                </p>
            );
        } else {
            formArea = (
                <div className="space-y-2">
                    <h3 className="text-lg">Write a review</h3>
                    {props.eligibility === undefined ? (
                        <p className="text-sm text-muted-foreground">
                            You can review items you have marked as completed in My Lists.
                        </p>
                    ) : null}
                    <ReviewForm itemId={props.itemId} onCreated={handleCreated} />
                </div>
            );
        }
    }

    return (
        <section aria-labelledby="reviews-heading" className="space-y-4">
            <h2 id="reviews-heading" className="text-2xl">
                InterestFinder reviews
            </h2>
            <p className="text-sm text-muted-foreground">
                Ratings from InterestFinder members, on a scale of 1 to 5. These are
                separate from provider ratings.
            </p>

            {error ? <p role="alert">{error}</p> : null}
            {reviews === null && !error ? <p>Loading reviews...</p> : null}
            {shownReviews ? (
                <ReviewList
                    reviews={shownReviews}
                    currentUserId={props.currentUserId}
                    onUpdated={handleUpdated}
                    onDeleted={handleDeleted}
                />
            ) : null}

            {formArea}
        </section>
    );
}