"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuthPrompt } from "@/components/auth-prompt";
import { apiRequest } from "@/lib/api";
import {
  getHomeRows,
  getItemKey,
  homeCategories,
  readHomeSections,
} from "@/lib/home";
import type { HomeItem, HomeSection } from "@/lib/home";
import { getSavedItems } from "@/lib/saved-items";
import HomeItemCard from "./home-item-card";
import HomeRecommendations from "./home-recommendations";

function PopularRow(props: {
  items: HomeItem[];
  savedKeys: Set<string>;
  onSaved: () => void;
}) {
  let content = (
    <p className="home-row-empty">
      More discoveries will appear here soon. You can explore the catalog in
      Discover.
    </p>
  );
  if (props.items.length > 0) {
    content = (
      <ul
        className="home-card-grid home-card-grid-featured"
        aria-label="Popular Right Now"
      >
        {props.items.map(function (item) {
          const key = getItemKey(item);
          return (
            <li key={key}>
              <HomeItemCard
                item={item}
                saved={props.savedKeys.has(key)}
                layout="horizontal"
                onSaved={props.onSaved}
              />
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <section className="home-row" aria-labelledby="home-popular-title">
      <div className="home-row-heading">
        <h2 id="home-popular-title">Popular Right Now</h2>
        <Link href="/discover">
          <span className="home-row-link-desktop">View All Popular</span>
          <span className="home-row-link-mobile">View all</span>
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>
      {content}
    </section>
  );
}

function PopularLoading() {
  return (
    <section className="home-row" aria-label="Popular Right Now">
      <p className="sr-only" role="status">
        Loading featured discoveries...
      </p>
      <div className="home-row-heading">
        <h2>Popular Right Now</h2>
      </div>
      <ul className="home-card-grid home-card-grid-featured" aria-hidden="true">
        {homeCategories.map(function (category) {
          return (
            <li className="home-card-skeleton" key={category.value}>
              <div />
              <span />
              <span />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function HomeCatalog() {
  const { signedIn } = useAuthPrompt();
  const [sections, setSections] = useState<HomeSection[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [recommendationsKey, setRecommendationsKey] = useState(0);

  // a save anywhere on home can change what is recommended
  function refreshRecommendations() {
    setRecommendationsKey(function (previous) {
      return previous + 1;
    });
  }

  useEffect(
    function () {
      if (!signedIn) {
        return;
      }
      let cancelled = false;
      async function loadSavedItems() {
        try {
          const savedItems = await getSavedItems();
          const keys = new Set<string>();
          for (const savedItem of savedItems) {
            if (savedItem.catalog_item) {
              keys.add(getItemKey(savedItem.catalog_item));
            }
          }
          if (!cancelled) {
            setSavedKeys(keys);
          }
        } catch {
          // bookmarks still work without this list, so home keeps loading
        }
      }
      loadSavedItems();
      return function () {
        cancelled = true;
      };
    },
    [signedIn],
  );

  useEffect(
    function () {
      let cancelled = false;
      async function loadHome() {
        setSections(null);
        setError("");
        try {
          const result: unknown = await apiRequest("/home");
          const loaded = readHomeSections(result);
          if (!cancelled) {
            setSections(loaded);
          }
        } catch {
          if (!cancelled) {
            setError(
              "We could not load the featured discoveries. Please try again.",
            );
          }
        }
      }
      loadHome();
      return function () {
        cancelled = true;
      };
    },
    [attempt],
  );

  function retry() {
    setAttempt(function (previous) {
      return previous + 1;
    });
  }

  // popular and recommended load separately, so one failing never hides the other
  let popular;
  let availabilityMessage = null;
  if (error) {
    popular = (
      <Alert className="home-load-error" variant="destructive">
        <AlertDescription>{error}</AlertDescription>
        <Button type="button" variant="outline" onClick={retry}>
          Try again
        </Button>
      </Alert>
    );
  } else if (sections === null) {
    popular = <PopularLoading />;
  } else {
    const rows = getHomeRows(sections);
    if (rows.unavailable.length > 0 && rows.popular.length > 0) {
      availabilityMessage = (
        <p className="home-availability" role="status">
          Some categories are temporarily unavailable. You can still explore
          the others.
        </p>
      );
    }
    if (rows.popular.length === 0) {
      popular = (
        <section className="home-empty" aria-labelledby="home-empty-title">
          <h2 id="home-empty-title">Popular Right Now</h2>
          <p>
            No featured discoveries are available right now. Please check back
            soon.
          </p>
          <Button asChild variant="outline">
            <Link href="/discover">Explore Discover</Link>
          </Button>
        </section>
      );
    } else {
      popular = (
        <PopularRow
          items={rows.popular}
          savedKeys={savedKeys}
          onSaved={refreshRecommendations}
        />
      );
    }
  }

  return (
    <div className="home-catalog" aria-busy={sections === null && !error}>
      {availabilityMessage}
      {popular}
      <HomeRecommendations
        refreshKey={recommendationsKey}
        onSaved={refreshRecommendations}
      />
    </div>
  );
}
