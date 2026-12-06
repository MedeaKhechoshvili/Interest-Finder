import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthPromptProvider } from "@/components/auth-prompt";
import DiscoverResults from "@/components/discover/discover-results";
import { ApiError, apiRequest } from "@/lib/api";
import type { CatalogItem, DiscoverParams } from "@/lib/catalog";
import { makeItem, makeResponse } from "./fixtures";

vi.mock("@/lib/api", async function (importOriginal) {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, apiRequest: vi.fn() };
});
vi.mock("next/link", function () {
  return {
    default: function Link(props: React.ComponentProps<"a">) {
      return <a {...props} />;
    },
  };
});

const request = vi.mocked(apiRequest);

// a filtered movie search, as it looks in the url
const filtered: DiscoverParams = {
  q: "",
  category: "movies",
  page: 1,
  filters: { director: "nolan", year: "2010", genre: "Science Fiction" },
};

const inception = makeItem({ external_id: "27205", title: "Inception" });
const interstellar = makeItem({
  id: 12,
  external_id: "157336",
  title: "Interstellar",
});
const tenet = makeItem({ external_id: "577922", title: "Tenet" });

function savedRecord(item: CatalogItem, id: number, status: string) {
  return {
    id: id,
    item_id: id + 100,
    status: status,
    catalog_item: { category: item.category, external_id: item.external_id },
  };
}

function signedIn(ui: React.ReactElement) {
  return render(<AuthPromptProvider signedIn={true}>{ui}</AuthPromptProvider>);
}

function bookmark(title: string) {
  return screen.getByRole("button", { name: "Save " + title });
}

beforeEach(function () {
  request.mockReset();
});

describe("discover bookmarks", function () {
  it("fills saved and completed items from one saved-items request", async function () {
    request.mockImplementation(async function (path: string) {
      if (path === "/saved-items/") {
        return [
          savedRecord(interstellar, 1, "planned"),
          savedRecord(tenet, 2, "completed"),
        ];
      }
      return makeResponse([inception, interstellar, tenet]);
    });
    signedIn(<DiscoverResults params={filtered} />);
    await screen.findByText("Inception");

    expect(bookmark("Inception")).toHaveAttribute("aria-pressed", "false");
    expect(bookmark("Interstellar")).toHaveAttribute("aria-pressed", "true");
    // a completed item stays completed, so its bookmark cannot save it again
    expect(bookmark("Tenet")).toHaveAttribute("aria-pressed", "true");
    expect(bookmark("Tenet")).toBeDisabled();

    // no detail page is fetched just to draw the bookmarks
    const paths = request.mock.calls.map(function (call) {
      return call[0];
    });
    expect(paths.sort()).toEqual([
      "/items?category=movies&director=nolan&year=2010&genre=Science+Fiction&page=1&page_size=20",
      "/saved-items/",
    ]);
  });

  it("saves from a filtered card and stays on the results", async function () {
    request.mockImplementation(async function (path: string, method?: string) {
      if (path === "/saved-items/" && method === "POST") {
        return { id: 9, item_id: 77, status: "planned" };
      }
      if (path === "/saved-items/") {
        return [];
      }
      if (path === "/items/movies/27205") {
        return { data: { ...inception, id: 77 } };
      }
      return makeResponse([inception]);
    });
    signedIn(<DiscoverResults params={filtered} />);
    await screen.findByText("Inception");

    const button = bookmark("Inception");
    // the bookmark and the detail link are separate controls
    expect(button.closest("a")).toBeNull();
    expect(screen.getByRole("link", { name: "Inception" })).toHaveAttribute(
      "href",
      "/items/movies/27205?from=discover&category=movies&director=nolan&year=2010&genre=Science+Fiction",
    );

    await userEvent.click(button);
    expect(
      await screen.findByText("Added to your Planned list."),
    ).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(request).toHaveBeenCalledWith("/saved-items/", "POST", {
      item_id: 77,
    });
    // the filtered results are still on screen
    expect(screen.getByText("Inception")).toBeInTheDocument();
  });

  it("sends one save when the bookmark is clicked quickly twice", async function () {
    let finishSave: (value: unknown) => void = function () {};
    request.mockImplementation(async function (path: string, method?: string) {
      if (path === "/saved-items/" && method === "POST") {
        return new Promise(function (resolve) {
          finishSave = resolve;
        });
      }
      if (path === "/saved-items/") {
        return [];
      }
      return makeResponse([interstellar]);
    });
    signedIn(<DiscoverResults params={filtered} />);
    await screen.findByText("Interstellar");

    const button = bookmark("Interstellar");
    button.click();
    button.click();
    await waitFor(function () {
      expect(button).toBeDisabled();
    });
    finishSave({ id: 3, item_id: 12, status: "planned" });
    await screen.findByText("Added to your Planned list.");

    const saves = request.mock.calls.filter(function (call) {
      return call[1] === "POST";
    });
    expect(saves).toHaveLength(1);
  });

  it("explains a failed save and leaves the bookmark empty", async function () {
    request.mockImplementation(async function (path: string, method?: string) {
      if (path === "/saved-items/" && method === "POST") {
        throw new Error("Could not reach the backend. Please try again.");
      }
      if (path === "/saved-items/") {
        return [];
      }
      return makeResponse([interstellar]);
    });
    signedIn(<DiscoverResults params={filtered} />);
    await screen.findByText("Interstellar");

    await userEvent.click(bookmark("Interstellar"));
    expect(
      await screen.findByText("Could not reach the backend. Please try again."),
    ).toBeInTheDocument();
    expect(bookmark("Interstellar")).toHaveAttribute("aria-pressed", "false");
    expect(bookmark("Interstellar")).toBeEnabled();
  });

  it("asks a guest to log in and come back to the same filtered results", async function () {
    request.mockResolvedValue(makeResponse([inception]));
    render(
      <AuthPromptProvider signedIn={false}>
        <DiscoverResults params={filtered} />
      </AuthPromptProvider>,
    );
    await screen.findByText("Inception");

    await userEvent.click(bookmark("Inception"));
    const login = await screen.findByRole("link", { name: "Log In" });
    const next = new URL(login.getAttribute("href") || "", "http://x");
    expect(next.searchParams.get("next")).toBe(
      "/discover?category=movies&director=nolan&year=2010&genre=Science+Fiction",
    );
    // guests never load saved items
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("discover filter messages", function () {
  it("shows the provider notice about a partly checked filter", async function () {
    request.mockResolvedValue(
      makeResponse([inception], {
        notice: "Genre was checked on the first 200 movies that match the keyword.",
      }),
    );
    render(
      <AuthPromptProvider signedIn={false}>
        <DiscoverResults params={{ ...filtered, q: "love" }} />
      </AuthPromptProvider>,
    );
    expect(
      await screen.findByText(/checked on the first 200 movies/),
    ).toBeInTheDocument();
  });

  it("explains a filter the catalog cannot use and offers to clear it", async function () {
    request.mockRejectedValue(
      new ApiError("The city 'Atlantis' could not be found.", 400),
    );
    render(
      <AuthPromptProvider signedIn={false}>
        <DiscoverResults
          params={{
            q: "",
            category: "attractions",
            page: 1,
            filters: { city: "Atlantis" },
          }}
        />
      </AuthPromptProvider>,
    );
    expect(
      await screen.findByRole("heading", {
        name: "We could not run this search.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The city 'Atlantis' could not be found."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Clear filters" })).toHaveAttribute(
      "href",
      "/discover?category=attractions",
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
