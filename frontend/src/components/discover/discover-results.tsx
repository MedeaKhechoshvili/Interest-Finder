"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Info, RotateCcw } from "lucide-react";
import { useAuthPrompt } from "@/components/auth-prompt";
import BookmarkButton from "@/components/bookmark-button";
import ItemCard from "@/components/item-card";
import Pagination from "@/components/discover/pagination";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError, apiRequest } from "@/lib/api";
import {
  categoryLabel,
  discoverUrl,
  hasFilters,
  itemsApiPath,
} from "@/lib/catalog";
import type { DiscoverParams, ItemsResponse } from "@/lib/catalog";
import { discoverDetailHref } from "@/lib/detail-return";
import { getSavedItems } from "@/lib/saved-items";

interface DiscoverResultsProps {
  params: DiscoverParams;
}

type Status = "loading" | "error" | "invalid" | "done";

function itemKey(item: { category: string; external_id: string }) {
  return item.category + ":" + item.external_id;
}

// one request for the whole list tells which bookmarks start filled
async function loadSavedKeys() {
  try {
    const savedItems = await getSavedItems();
    const keys = new Set<string>();

    for (const savedItem of savedItems) {
      if (savedItem.catalog_item) {
        keys.add(itemKey(savedItem.catalog_item));
      }
    }

    return keys;
  } catch {
    // the bookmarks still save without this list
    return new Set<string>();
  }
}

export default function DiscoverResults(props: DiscoverResultsProps) {
  const params = props.params;
  const { signedIn } = useAuthPrompt();
  const [status, setStatus] = useState<Status>("loading");
  const [result, setResult] = useState<ItemsResponse | null>(null);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const apiPath = itemsApiPath(params);
  // the card layout follows the selected category
  const layout = params.category ?? "all";

  useEffect(
    function () {
      // an older search finishing late must not replace newer results
      let current = true;
      let savedRequest = Promise.resolve(new Set<string>());

      if (signedIn) {
        savedRequest = loadSavedKeys();
      }

      Promise.all([apiRequest(apiPath), savedRequest])
        .then(function ([data, keys]: [ItemsResponse, Set<string>]) {
          if (current) {
            setResult(data);
            setSavedKeys(keys);
            setStatus("done");
          }
        })
        .catch(function (requestError: Error) {
          if (current) {
            setError(requestError.message || "Something went wrong.");
            // a 400 means the search itself cannot run, such as an unknown city
            const invalid =
              requestError instanceof ApiError && requestError.status === 400;
            setStatus(invalid ? "invalid" : "error");
          }
        });

      return function () {
        current = false;
      };
    },
    [apiPath, attempt, signedIn],
  );

  function retry() {
    setStatus("loading");
    setAttempt(attempt + 1);
  }

  if (status === "loading") {
    return (
      <section className="discover-results" aria-busy="true">
        <p className="discover-summary" role="status">
          Loading results...
        </p>
        <div
          className="discover-grid"
          data-layout={layout}
          aria-hidden="true"
        >
          {[1, 2, 3, 4, 5, 6, 7, 8].map(function (number) {
            return <div className="discover-skeleton" key={number} />;
          })}
        </div>
      </section>
    );
  }

  let clearFilters = null;

  if (hasFilters(params.filters)) {
    // clearing keeps the keyword and the category
    clearFilters = (
      <Link
        href={discoverUrl({ ...params, page: 1, filters: {} })}
        className="discover-reset"
      >
        Clear filters
      </Link>
    );
  }

  if (status === "invalid") {
    return (
      <section className="discover-results">
        <div className="discover-empty" role="status">
          <h2>We could not run this search.</h2>
          <p>{error}</p>
          {clearFilters}
        </div>
      </section>
    );
  }

  if (status === "error" || !result) {
    return (
      <section className="discover-results">
        <Alert variant="destructive" className="discover-error">
          <AlertTitle>We could not load results.</AlertTitle>
          <AlertDescription>
            <p>{error}</p>
            <p>The catalog service may be busy. Please try again.</p>
          </AlertDescription>
        </Alert>
        <Button
          type="button"
          variant="outline"
          className="secondary-button"
          onClick={retry}
        >
          <RotateCcw aria-hidden="true" />
          Try again
        </Button>
      </section>
    );
  }

  const items = result.data;
  const meta = result.meta;

  if (items.length === 0) {
    let message = "No results found.";
    let hint = "Try different words or another category.";

    if (params.q) {
      message = 'No results found for "' + params.q + '".';
    }

    if (clearFilters) {
      message = "No results match these filters.";
      hint =
        "Every filter has to match. Try fewer filters, or check the spelling.";
    }

    return (
      <section className="discover-results">
        <div className="discover-empty" role="status">
          <h2>{message}</h2>
          <p>{hint}</p>
          {clearFilters}
        </div>
      </section>
    );
  }

  const first = (meta.page - 1) * meta.page_size + 1;
  const last = first + items.length - 1;
  let scope = "all categories";

  if (params.category) {
    scope = categoryLabel(params.category).toLowerCase();
  }

  return (
    <section
      className="discover-results"
      aria-labelledby="discover-results-heading"
    >
      <h2 id="discover-results-heading" className="sr-only">
        Results
      </h2>
      <p className="discover-summary" role="status">
        Showing {first}–{last} of {meta.total.toLocaleString("en-US")} results
        in {scope}
      </p>
      {meta.notice ? (
        <Alert className="discover-notice">
          <Info aria-hidden="true" />
          <AlertDescription>{meta.notice}</AlertDescription>
        </Alert>
      ) : null}
      <div className="discover-grid" data-layout={layout}>
        {items.map(function (item, index) {
          const key = itemKey(item);
          return (
            <ItemCard
              key={key}
              item={item}
              href={discoverDetailHref(item, params)}
              eagerImage={index < 4}
              bookmark={
                <BookmarkButton
                  item={item}
                  saved={savedKeys.has(key)}
                  returnTo={discoverUrl(params)}
                />
              }
            />
          );
        })}
      </div>
      <Pagination params={params} meta={meta} />
    </section>
  );
}
