"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useAuthPrompt } from "@/components/auth-prompt";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api";
import {
  recommendationDetailHref,
  recommendationsAnchor,
  returnItemKey,
  returnItemParam,
} from "@/lib/detail-return";
import { readRecommendations } from "@/lib/home";
import type { Recommendations } from "@/lib/home";
import HomeItemCard from "./home-item-card";

interface HomeRecommendationsProps {
  // changes whenever something on home was saved, so suggestions reload
  refreshKey: number;
  onSaved: () => void;
}

type RecommendationState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: Recommendations };

function RecommendationMessage(props: {
  title: string;
  text?: string;
  href: string;
  action: string;
}) {
  return (
    <div className="home-row-empty home-recommendations-message">
      <p className="home-recommendations-title">{props.title}</p>
      {props.text ? <p>{props.text}</p> : null}
      <Button asChild variant="outline">
        <Link href={props.href}>{props.action}</Link>
      </Button>
    </div>
  );
}

export default function HomeRecommendations(props: HomeRecommendationsProps) {
  const { signedIn } = useAuthPrompt();
  const [state, setState] = useState<RecommendationState>({
    status: "loading",
  });
  const [attempt, setAttempt] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returned = useRef(false);

  useEffect(
    function () {
      if (!signedIn) {
        return;
      }
      let cancelled = false;
      async function loadRecommendations() {
        try {
          const result: unknown = await apiRequest("/recommendations/");
          const data = readRecommendations(result);
          if (!cancelled) {
            setState({ status: "ready", data: data });
          }
        } catch {
          if (!cancelled) {
            setState({ status: "error" });
          }
        }
      }
      loadRecommendations();
      return function () {
        cancelled = true;
      };
    },
    [signedIn, attempt, props.refreshKey],
  );

  // coming back to an open home tab picks up saves and ratings made elsewhere
  useEffect(
    function () {
      if (!signedIn) {
        return;
      }
      function reload() {
        if (document.visibilityState === "visible") {
          setAttempt(function (previous) {
            return previous + 1;
          });
        }
      }
      function reloadRestoredPage(event: PageTransitionEvent) {
        if (event.persisted) {
          reload();
        }
      }
      document.addEventListener("visibilitychange", reload);
      window.addEventListener("pageshow", reloadRestoredPage);
      return function () {
        document.removeEventListener("visibilitychange", reload);
        window.removeEventListener("pageshow", reloadRestoredPage);
      };
    },
    [signedIn],
  );

  // back from an item's detail page: focus that card, or the heading if it left
  useEffect(
    function () {
      if (returned.current || !signedIn || state.status === "loading") {
        return;
      }
      const key = new URLSearchParams(window.location.search).get(
        returnItemParam,
      );
      if (key === null) {
        return;
      }
      returned.current = true;

      let card: HTMLElement | null = null;
      const cards =
        sectionRef.current?.querySelectorAll<HTMLElement>("[data-item-key]") ??
        [];
      for (const entry of cards) {
        if (entry.dataset.itemKey === key) {
          card = entry;
        }
      }
      const link = card?.querySelector<HTMLElement>(".home-item-title-link");
      const target = card && link ? card : headingRef.current;
      const focusTarget = card && link ? link : headingRef.current;
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ block: "center", inline: "nearest" });
      }
      focusTarget?.focus({ preventScroll: true });

      // a refresh of home should not jump back to the card again
      window.history.replaceState(null, "", "/#" + recommendationsAnchor);
    },
    [signedIn, state],
  );

  function retry() {
    setState({ status: "loading" });
    setAttempt(function (previous) {
      return previous + 1;
    });
  }

  let content;
  let busy = false;

  if (!signedIn) {
    content = (
      <RecommendationMessage
        title="Log in to get recommendations"
        text="Suggestions are based on the items you save and rate."
        href="/login?next=%2F"
        action="Log in"
      />
    );
  } else if (state.status === "loading") {
    busy = true;
    content = (
      <>
        <p className="sr-only" role="status">
          Loading your recommendations...
        </p>
        <ul
          className="home-card-grid home-recommendations-grid"
          aria-hidden="true"
        >
          {[1, 2, 3, 4].map(function (number) {
            return (
              <li className="home-card-skeleton" key={number}>
                <div />
                <span />
                <span />
              </li>
            );
          })}
        </ul>
      </>
    );
  } else if (state.status === "error") {
    content = (
      <div className="home-row-empty home-recommendations-message" role="alert">
        <p className="home-recommendations-title">
          We could not load your recommendations.
        </p>
        <p>Popular items above are still available. Please try again.</p>
        <Button type="button" variant="outline" onClick={retry}>
          <RotateCcw aria-hidden="true" />
          Try again
        </Button>
      </div>
    );
  } else if (!state.data.hasActivity) {
    content = (
      <RecommendationMessage
        title="Save a few favorites to get recommendations"
        text="Save or rate movies, books, music, and places you like, and similar picks will appear here."
        href="/discover"
        action="Browse Discover"
      />
    );
  } else if (state.data.items.length === 0) {
    content = (
      <RecommendationMessage
        title="No close matches yet"
        text="Nothing in the catalog closely matches what you saved and rated so far. Saving a few more favorites will help."
        href="/discover"
        action="Browse Discover"
      />
    );
  } else {
    // on small screens the row scrolls sideways and shows part of the next card
    content = (
      <ul
        className="home-card-grid home-recommendations-grid"
        aria-label="Recommended for You"
      >
        {state.data.items.map(function (entry) {
          const key = returnItemKey(entry.item);
          return (
            <li key={key} data-item-key={key}>
              <HomeItemCard
                item={entry.item}
                reason={entry.reason}
                href={recommendationDetailHref(entry.item)}
                onSaved={props.onSaved}
              />
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section
      ref={sectionRef}
      id={recommendationsAnchor}
      className="home-row home-recommendations"
      aria-labelledby="home-recommended-title"
      aria-describedby="home-recommended-description"
      aria-busy={busy}
    >
      <div className="home-row-heading">
        <h2 id="home-recommended-title" ref={headingRef} tabIndex={-1}>
          Recommended for You
        </h2>
      </div>
      <p className="sr-only" id="home-recommended-description">
        Suggestions based on the items you saved and rated.
      </p>
      {content}
    </section>
  );
}
