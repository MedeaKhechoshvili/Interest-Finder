import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, describe, expect, vi, beforeEach } from "vitest";
import HomeCatalog from "@/components/home/home-catalog";
import HomeHero from "@/components/home/home-hero";
import HomeItemCard from "@/components/home/home-item-card";
import HomePage from "@/app/page";
import { AuthPromptProvider } from "@/components/auth-prompt";
import { apiRequest } from "@/lib/api";
import { readHomeSections } from "@/lib/home";
import fixture from "../../fixtures/home/response.json";

vi.mock("@/lib/api", function () {
  return { apiRequest: vi.fn() };
});
vi.mock("next/link", function () {
  return {
    default: function Link(props: React.ComponentProps<"a">) {
      return <a {...props} />;
    },
  };
});
const book = readHomeSections(fixture)[1].items[0];
const lostInStone = readHomeSections(fixture)[1].items[1];
const midnightExpress = readHomeSections(fixture)[0].items[1];

function recommendationsResponse(entries: [typeof book, string][]) {
  return {
    data: {
      items: entries.map(function ([item, reason]) {
        return { item: item, reason: reason, score: 3 };
      }),
      has_activity: true,
    },
    request_id: "r1",
  };
}

// a saved-item response in the shape returned by GET /saved-items/
const savedBook = {
  id: 7,
  user_id: 3,
  item_id: 42,
  status: "planned",
  saved_at: "2026-11-25T10:00:00Z",
  completed_at: null,
  updated_at: "2026-11-25T10:00:00Z",
  catalog_item: {
    id: 42,
    category: "books",
    provider: "google_books",
    external_id: "books-home-1",
    title: "The Silent Forest",
    description: null,
    image_url: null,
    year_or_date: null,
  },
};

beforeEach(function () {
  vi.mocked(apiRequest).mockReset();
  window.history.replaceState(null, "", "/");
});

function renderSignedInCard() {
  return render(
    <AuthPromptProvider signedIn={true}>
      <HomeItemCard item={book} />
    </AuthPromptProvider>,
  );
}

function renderCatalog() {
  return render(
    <AuthPromptProvider signedIn={false}>
      <HomeCatalog />
    </AuthPromptProvider>,
  );
}

describe("home catalog", function () {
  it("shows a loading state while the request is pending", function () {
    vi.mocked(apiRequest).mockReturnValue(new Promise(function () {}));
    renderCatalog();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading featured discoveries",
    );
  });
  it("loads popular items and asks guests to log in for recommendations", async function () {
    vi.mocked(apiRequest).mockResolvedValue(fixture);
    renderCatalog();
    await screen.findByRole("article", { name: "Cure for Wellness" });
    expect(apiRequest).toHaveBeenCalledWith("/home");
    expect(apiRequest).not.toHaveBeenCalledWith("/recommendations/");
    expect(screen.getAllByRole("article")).toHaveLength(4);
    expect(
      screen.getByRole("heading", { name: "Recommended for You" }),
    ).toBeVisible();
    expect(screen.getByText("Log in to get recommendations")).toBeVisible();
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login?next=%2F",
    );
    expect(
      screen.getByRole("link", { name: "Explore The Silent Forest" }),
    ).toHaveAttribute("href", "/items/books/books-home-1");
  });
  it("shows popular items as horizontal cards", async function () {
    vi.mocked(apiRequest).mockResolvedValue(fixture);
    renderCatalog();
    await screen.findByRole("article", { name: "Cure for Wellness" });

    const popular = screen.getByRole("list", { name: "Popular Right Now" });
    expect(popular).toHaveClass("home-card-grid-featured");
    expect(popular.querySelectorAll(".home-item-card-horizontal")).toHaveLength(4);
  });

  it("keeps available categories visible when a provider returns no items", async function () {
    const partial = structuredClone(fixture);
    partial.data.sections[0].items = [];
    vi.mocked(apiRequest).mockResolvedValue(partial);
    renderCatalog();
    await screen.findByRole("article", { name: "The Silent Forest" });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Some categories are temporarily unavailable",
    );
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });
  it("shows a useful empty state", async function () {
    vi.mocked(apiRequest).mockResolvedValue({ data: { sections: [] } });
    renderCatalog();
    expect(
      await screen.findByText(/No featured discoveries are available/),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Explore Discover" }),
    ).toHaveAttribute("href", "/discover");
  });
  it("handles a sparse response without duplicating popular cards", async function () {
    vi.mocked(apiRequest).mockResolvedValue({
      data: {
        sections: [
          {
            ...fixture.data.sections[1],
            items: [fixture.data.sections[1].items[0]],
          },
        ],
      },
    });
    renderCatalog();
    const popular = await screen.findByRole("list", {
      name: "Popular Right Now",
    });
    expect(within(popular).getAllByRole("article")).toHaveLength(1);
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });
  it("shows a request failure and retries successfully", async function () {
    vi.mocked(apiRequest)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(fixture);
    renderCatalog();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We could not load",
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("article", { name: "Cure for Wellness" }),
    ).toBeVisible();
  });
  it("handles malformed success responses as an error", async function () {
    vi.mocked(apiRequest).mockResolvedValue({ data: "invalid" });
    renderCatalog();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We could not load",
    );
  });
});

describe("home catalog for signed in users", function () {
  it("marks items the user already saved when home loads", async function () {
    vi.mocked(apiRequest).mockImplementation(async function (path) {
      if (path === "/home") {
        return fixture;
      }
      if (path === "/recommendations/") {
        return recommendationsResponse([[lostInStone, "More by Jane Doe"]]);
      }
      return [savedBook];
    });
    render(
      <AuthPromptProvider signedIn={true}>
        <HomeCatalog />
      </AuthPromptProvider>,
    );
    const savedBookmark = await screen.findByRole("button", {
      name: "Save The Silent Forest",
    });
    await vi.waitFor(function () {
      expect(savedBookmark).toHaveAttribute("aria-pressed", "true");
    });
    expect(apiRequest).toHaveBeenCalledWith("/saved-items/");
    expect(
      screen.getByRole("button", { name: "Save Lost In Stone" }),
    ).toHaveAttribute("aria-pressed", "false");
  });
  it("still shows home when the saved list cannot be loaded", async function () {
    vi.mocked(apiRequest).mockImplementation(async function (path) {
      if (path === "/home") {
        return fixture;
      }
      throw new Error("The account service is unavailable.");
    });
    render(
      <AuthPromptProvider signedIn={true}>
        <HomeCatalog />
      </AuthPromptProvider>,
    );
    expect(await screen.findAllByRole("article")).toHaveLength(4);
    expect(
      screen.getByRole("button", { name: "Save The Silent Forest" }),
    ).toHaveAttribute("aria-pressed", "false");
    // recommendations fail on their own and popular items stay
    expect(
      await screen.findByText("We could not load your recommendations."),
    ).toBeVisible();
  });
});

describe("recommended for you", function () {
  function renderSignedIn() {
    return render(
      <AuthPromptProvider signedIn={true}>
        <HomeCatalog />
      </AuthPromptProvider>,
    );
  }

  function mockApi(recommendations: () => unknown) {
    vi.mocked(apiRequest).mockImplementation(async function (path, method) {
      if (path === "/home") {
        return fixture;
      }
      if (path === "/recommendations/") {
        return recommendations();
      }
      if (path === "/saved-items/" && method === "POST") {
        return savedBook;
      }
      if (typeof path === "string" && path.startsWith("/items/")) {
        return { data: { ...lostInStone, id: 43 }, request_id: "detail" };
      }
      return [];
    });
  }

  it("asks a new account to save a few favorites", async function () {
    mockApi(function () {
      return { data: { items: [], has_activity: false }, request_id: "r" };
    });
    renderSignedIn();
    expect(
      await screen.findByText("Save a few favorites to get recommendations"),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Browse Discover" }),
    ).toHaveAttribute("href", "/discover");
    expect(screen.queryByRole("link", { name: /Refine/ })).toBeNull();
  });

  it("says so when the activity has no close matches", async function () {
    mockApi(function () {
      return { data: { items: [], has_activity: true }, request_id: "r" };
    });
    renderSignedIn();
    expect(await screen.findByText("No close matches yet")).toBeVisible();
    expect(
      screen.queryByText("Save a few favorites to get recommendations"),
    ).toBeNull();
  });

  it("shows each suggestion with its reason and detail link", async function () {
    mockApi(function () {
      return recommendationsResponse([
        [lostInStone, "More by Jane Doe"],
        [midnightExpress, "Thriller, like Cure for Wellness"],
      ]);
    });
    renderSignedIn();
    const list = await screen.findByRole("list", { name: "Recommended for You" });
    const cards = within(list).getAllByRole("article");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText("More by Jane Doe")).toHaveClass(
      "home-item-reason",
    );
    expect(
      within(cards[1]).getByText("Thriller, like Cure for Wellness"),
    ).toBeVisible();
    // the title, the artwork, and explore all open the same detail page
    const detail =
      "/items/books/" + lostInStone.external_id + "?from=recommendations";
    for (const name of [
      "Lost In Stone",
      "View details for Lost In Stone",
      "Explore Lost In Stone",
    ]) {
      expect(within(cards[0]).getByRole("link", { name: name })).toHaveAttribute(
        "href",
        detail,
      );
    }
    // the bookmark stays a separate action outside every link
    const bookmark = within(cards[0]).getByRole("button", {
      name: "Save Lost In Stone",
    });
    expect(bookmark.closest("a")).toBeNull();
    expect(screen.queryByRole("link", { name: /Refine/ })).toBeNull();
  });

  it("reloads after a save so the saved suggestion disappears", async function () {
    let calls = 0;
    mockApi(function () {
      calls += 1;
      if (calls === 1) {
        return recommendationsResponse([[lostInStone, "More by Jane Doe"]]);
      }
      return recommendationsResponse([
        [midnightExpress, "Thriller, like Cure for Wellness"],
      ]);
    });
    renderSignedIn();
    const list = await screen.findByRole("list", { name: "Recommended for You" });
    await userEvent.click(
      within(list).getByRole("button", { name: "Save Lost In Stone" }),
    );
    expect(
      await screen.findByText("Thriller, like Cure for Wellness"),
    ).toBeVisible();
    expect(screen.queryByText("More by Jane Doe")).toBeNull();
    expect(calls).toBe(2);
  });

  it("shows a separate error and retries", async function () {
    let fail = true;
    mockApi(function () {
      if (fail) {
        fail = false;
        throw new Error("offline");
      }
      return recommendationsResponse([[lostInStone, "More by Jane Doe"]]);
    });
    renderSignedIn();
    expect(
      await screen.findByText("We could not load your recommendations."),
    ).toBeVisible();
    expect(
      screen.getByRole("article", { name: "Cure for Wellness" }),
    ).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("More by Jane Doe")).toBeVisible();
  });

  it("treats a malformed response as an error", async function () {
    mockApi(function () {
      return { data: { items: [{ item: lostInStone }], has_activity: true } };
    });
    renderSignedIn();
    expect(
      await screen.findByText("We could not load your recommendations."),
    ).toBeVisible();
  });

  it("puts focus back on the card that was opened", async function () {
    window.history.replaceState(
      null,
      "",
      "/?recommended=" +
        encodeURIComponent("books:" + lostInStone.external_id) +
        "#recommendations",
    );
    mockApi(function () {
      return recommendationsResponse([
        [midnightExpress, "Thriller, like Cure for Wellness"],
        [lostInStone, "More by Jane Doe"],
      ]);
    });
    renderSignedIn();
    const title = await screen.findByRole("link", { name: "Lost In Stone" });
    await vi.waitFor(function () {
      expect(title).toHaveFocus();
    });
    // the address is tidied so a refresh does not jump again
    expect(window.location.search).toBe("");
    expect(window.location.hash).toBe("#recommendations");
  });

  it("focuses the section heading when the opened item is no longer recommended", async function () {
    window.history.replaceState(
      null,
      "",
      "/?recommended=" +
        encodeURIComponent("books:" + lostInStone.external_id) +
        "#recommendations",
    );
    mockApi(function () {
      return recommendationsResponse([
        [midnightExpress, "Thriller, like Cure for Wellness"],
      ]);
    });
    renderSignedIn();
    const heading = await screen.findByRole("heading", {
      name: "Recommended for You",
    });
    await screen.findByText("Thriller, like Cure for Wellness");
    await vi.waitFor(function () {
      expect(heading).toHaveFocus();
    });
  });

  it("leaves focus alone on a normal visit", async function () {
    mockApi(function () {
      return recommendationsResponse([[lostInStone, "More by Jane Doe"]]);
    });
    renderSignedIn();
    await screen.findByText("More by Jane Doe");
    expect(document.body).toHaveFocus();
  });

  it("reloads when the tab becomes visible again", async function () {
    let calls = 0;
    mockApi(function () {
      calls += 1;
      return recommendationsResponse([[lostInStone, "More by Jane Doe"]]);
    });
    renderSignedIn();
    await screen.findByText("More by Jane Doe");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(function () {
      expect(calls).toBe(2);
    });
  });
});

describe("home page", function () {
  it("puts the hero and the featured rows in the main landmark", async function () {
    vi.mocked(apiRequest).mockResolvedValue(fixture);
    render(
      <AuthPromptProvider signedIn={false}>
        <HomePage />
      </AuthPromptProvider>,
    );
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main");
    expect(screen.getByRole("heading", { level: 1 })).toBeVisible();
    expect(screen.getByRole("search")).toBeVisible();
    expect(await screen.findAllByRole("article")).toHaveLength(4);
    expect(screen.getByText("Log in to get recommendations")).toBeVisible();
  });
});

describe("home controls", function () {
  it("provides a native GET search and supported category destinations", function () {
    render(<HomeHero />);
    const search = screen.getByRole("search");
    expect(search).toHaveAttribute("action", "/discover");
    expect(search).toHaveAttribute("method", "get");
    expect(screen.getByRole("searchbox")).toHaveAttribute("name", "q");
    expect(screen.getByRole("link", { name: "Books" })).toHaveAttribute(
      "href",
      "/discover?category=books",
    );
  });
  it("falls back when an image is absent or fails", function () {
    const view = render(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={book} />
      </AuthPromptProvider>,
    );
    fireEvent.error(
      screen.getByRole("img", { name: "The Silent Forest artwork" }),
    );
    expect(
      screen.getByRole("img", {
        name: "No image available for The Silent Forest",
      }),
    ).toBeVisible();
    view.rerender(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={{ ...book, image_url: null }} />
      </AuthPromptProvider>,
    );
    expect(screen.getByText("Image unavailable")).toBeVisible();
  });
  it("puts the bookmark beside the category in a horizontal card", function () {
    const { container } = render(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={book} layout="horizontal" />
      </AuthPromptProvider>,
    );
    const bookmark = screen.getByRole("button", { name: "Save The Silent Forest" });

    expect(bookmark.closest(".home-item-top")).not.toBeNull();
    expect(container.querySelector(".home-item-picture")).not.toContainElement(bookmark);
    expect(screen.getByRole("link", { name: "Explore The Silent Forest" })).toHaveAttribute(
      "href",
      "/items/books/books-home-1",
    );
    expect(container.querySelector(".home-item-metadata")).toBeInTheDocument();
  });

  it("frames horizontal artwork by its loaded shape", function () {
    const { container } = render(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={book} layout="horizontal" />
      </AuthPromptProvider>,
    );
    const picture = container.querySelector(".home-item-picture") as HTMLElement;
    const image = screen.getByRole("img", { name: "The Silent Forest artwork" });

    expect(picture).toHaveAttribute("data-shape", "loading");
    Object.defineProperty(image, "naturalWidth", { value: 500, configurable: true });
    Object.defineProperty(image, "naturalHeight", { value: 333, configurable: true });
    fireEvent.load(image);
    expect(picture).toHaveAttribute("data-shape", "landscape");

    fireEvent.error(image);
    expect(
      screen.getByRole("img", { name: "No image available for The Silent Forest" }),
    ).toBeVisible();
    expect(picture).toHaveAttribute("data-shape", "none");
  });

  it("opens login for guest bookmarks and preserves the home return path", async function () {
    render(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={book} />
      </AuthPromptProvider>,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save The Silent Forest" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Join InterestFinder" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Log In" })).toHaveAttribute(
      "href",
      "/login?next=%2F",
    );
    // guests never reach the saved-items api
    expect(apiRequest).not.toHaveBeenCalled();
  });
  it("saves a signed in user's bookmark to the planned list", async function () {
    vi.mocked(apiRequest).mockImplementation(async function (path) {
      if (path === "/items/books/books-home-1") {
        return { data: { ...book, id: 42 }, request_id: "detail" };
      }
      return savedBook;
    });
    renderSignedInCard();
    const bookmark = screen.getByRole("button", {
      name: "Save The Silent Forest",
    });
    expect(bookmark).toHaveAccessibleDescription("Save to your Planned list.");
    expect(bookmark).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(bookmark);

    expect(
      await screen.findByText("Added to your Planned list."),
    ).toBeVisible();
    expect(apiRequest).toHaveBeenCalledWith("/items/books/books-home-1");
    expect(apiRequest).toHaveBeenCalledWith("/saved-items/", "POST", {
      item_id: 42,
    });
    expect(bookmark).toHaveAttribute("aria-pressed", "true");
    expect(bookmark).toBeDisabled();
    expect(bookmark).toHaveAccessibleDescription("Saved in My Lists.");
    expect(
      screen.queryByRole("dialog", { name: "Join InterestFinder" }),
    ).toBeNull();
  });
  it("uses the local catalog id directly when home already has it", async function () {
    vi.mocked(apiRequest).mockResolvedValue(savedBook);
    render(
      <AuthPromptProvider signedIn={true}>
        <HomeItemCard item={{ ...book, id: 42 }} />
      </AuthPromptProvider>,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save The Silent Forest" }),
    );
    expect(
      await screen.findByText("Added to your Planned list."),
    ).toBeVisible();
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(apiRequest).toHaveBeenCalledWith("/saved-items/", "POST", {
      item_id: 42,
    });
  });
  it("tells the user when the item is already in their list", async function () {
    vi.mocked(apiRequest).mockImplementation(async function (path) {
      if (path === "/items/books/books-home-1") {
        return { data: { ...book, id: 42 }, request_id: "detail" };
      }
      throw new Error("Item is already saved");
    });
    renderSignedInCard();
    const bookmark = screen.getByRole("button", {
      name: "Save The Silent Forest",
    });
    await userEvent.click(bookmark);
    expect(
      await screen.findByText("This item is already in your list."),
    ).toBeVisible();
    expect(bookmark).toHaveAttribute("aria-pressed", "true");
  });
  it("shows a save failure and lets the user try again", async function () {
    vi.mocked(apiRequest).mockRejectedValueOnce(
      new Error("Could not reach the backend. Please try again."),
    );
    renderSignedInCard();
    const bookmark = screen.getByRole("button", {
      name: "Save The Silent Forest",
    });
    await userEvent.click(bookmark);
    expect(
      await screen.findByText("Could not reach the backend. Please try again."),
    ).toBeVisible();
    expect(bookmark).toHaveAttribute("aria-pressed", "false");
    expect(bookmark).toBeEnabled();

    vi.mocked(apiRequest).mockImplementation(async function (path) {
      if (path === "/items/books/books-home-1") {
        return { data: { ...book, id: 42 }, request_id: "detail" };
      }
      return savedBook;
    });
    await userEvent.click(bookmark);
    expect(
      await screen.findByText("Added to your Planned list."),
    ).toBeVisible();
  });
  it("shows a general message when the error has no text", async function () {
    vi.mocked(apiRequest).mockRejectedValueOnce("network down");
    renderSignedInCard();
    await userEvent.click(
      screen.getByRole("button", { name: "Save The Silent Forest" }),
    );
    expect(
      await screen.findByText("We could not save this item. Please try again."),
    ).toBeVisible();
  });
  it("labels provider ratings without converting a ten-point score into five stars", function () {
    const item = {
      ...readHomeSections(fixture)[0].items[0],
      community_rating: null,
      source_rating: 8.6,
    };
    render(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={item} />
      </AuthPromptProvider>,
    );
    expect(
      screen.getByLabelText("TMDB rating: 8.6 out of 10"),
    ).toHaveTextContent("8.6/10");
    expect(document.querySelector(".home-rating-stars")).toBeNull();
  });
  it("shows a five-point score the same way, with one star and its scale", function () {
    const item = {
      ...book,
      provider: "musicbrainz" as const,
      community_rating: null,
      source_rating: 4.55,
    };
    render(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={item} />
      </AuthPromptProvider>,
    );
    const rating = screen.getByLabelText("MusicBrainz rating: 4.5 out of 5");
    expect(rating).toHaveTextContent("4.5/5");
    expect(rating.querySelectorAll("svg")).toHaveLength(1);
  });
  it("prefers the community rating once members have reviewed an item", function () {
    const item = { ...book, community_rating: 5, community_review_count: 1, source_rating: null };
    render(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={item} />
      </AuthPromptProvider>,
    );
    expect(
      screen.getByLabelText("InterestFinder rating: 5.0 out of 5"),
    ).toHaveTextContent("5.0/5");
    expect(screen.queryByText("Not rated yet")).toBeNull();
  });
  it("shows an explicit unrated state instead of an invented score", function () {
    const item = { ...book, community_rating: null, source_rating: null };
    render(
      <AuthPromptProvider signedIn={false}>
        <HomeItemCard item={item} />
      </AuthPromptProvider>,
    );
    expect(screen.getByText("Not rated yet")).toBeVisible();
  });
});
