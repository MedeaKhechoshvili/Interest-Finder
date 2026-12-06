import { describe, expect, it } from "vitest";
import {
  discoverDetailHref,
  getDetailReturn,
  recommendationDetailHref,
} from "@/lib/detail-return";

const dune = { category: "books" as const, external_id: "dune 1" };

function returnFor(href: string) {
  return getDetailReturn(new URL(href, "http://localhost").searchParams, dune);
}

describe("detail return links", function () {
  it("sends a recommendation back to its card on home", function () {
    const href = recommendationDetailHref(dune);
    expect(href).toBe("/items/books/dune%201?from=recommendations");
    expect(returnFor(href)).toEqual({
      href: "/?recommended=books%3Adune+1#recommendations",
      label: "Back to recommendations",
    });
  });

  it("keeps the discover search, category, filters, and page", function () {
    const href = discoverDetailHref(dune, {
      q: "spice",
      category: "books",
      page: 4,
      filters: { author: "Frank Herbert", subject: "Fiction" },
    });
    expect(href).toBe(
      "/items/books/dune%201?from=discover&q=spice&category=books&author=Frank+Herbert&subject=Fiction&page=4",
    );
    expect(returnFor(href)).toEqual({
      href: "/discover?q=spice&category=books&author=Frank+Herbert&subject=Fiction&page=4",
      label: "Back to Discover",
    });
  });

  it("restores a filtered movie search from the detail page", function () {
    const movie = { category: "movies" as const, external_id: "27205" };
    const href = discoverDetailHref(movie, {
      q: "",
      category: "movies",
      page: 2,
      filters: { director: "nolan", year: "2010", genre: "Science Fiction" },
    });
    const search = new URL(href, "http://localhost").searchParams;
    expect(getDetailReturn(search, movie)).toEqual({
      href: "/discover?category=movies&director=nolan&year=2010&genre=Science+Fiction&page=2",
      label: "Back to Discover",
    });
  });

  it("keeps a plain discover visit plain", function () {
    const href = discoverDetailHref(dune, {
      q: "",
      category: null,
      page: 1,
      filters: {},
    });
    expect(href).toBe("/items/books/dune%201?from=discover");
    expect(returnFor(href).href).toBe("/discover");
  });

  it("falls back to discover for direct visits and unknown values", function () {
    const fallback = { href: "/discover", label: "Back to Discover" };
    expect(getDetailReturn(null, dune)).toEqual(fallback);
    expect(returnFor("/items/books/dune%201")).toEqual(fallback);
    expect(returnFor("/items/books/dune%201?from=https://example.com")).toEqual(
      fallback,
    );
    expect(
      getDetailReturn(new URLSearchParams("from=recommendations"), {
        category: "games",
        external_id: "x",
      }),
    ).toEqual(fallback);
  });

  it("drops discover values the search page would not accept", function () {
    expect(
      returnFor(
        "/items/books/x?from=discover&category=games&year=abc&page=-2&next=//evil.example",
      ).href,
    ).toBe("/discover");
  });
});
