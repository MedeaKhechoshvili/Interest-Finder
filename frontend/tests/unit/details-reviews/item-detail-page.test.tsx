import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));

vi.mock("@/lib/api", () => ({ apiRequest }));

vi.mock("next/navigation", () => ({
  useParams: () => ({ category: "books", externalId: "book-12" }),
  usePathname: () => "/items/books/book-12",
  // the page reads where it was opened from out of its own address
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

import ItemDetailPage from "@/app/items/[category]/[externalId]/page";
import type { Review } from "@/components/reviews/types";
import type { SavedItem, SavedItemStatus } from "@/lib/saved-items";

const item = {
  id: 12,
  category: "books",
  provider: "google_books",
  external_id: "book-12",
  title: "Test Book",
  description: "A book for the detail page.",
  image_url: null,
  year_or_date: "2025",
  source_rating: 4.5,
  source_rating_count: 10,
  community_rating: null,
  community_review_count: 0,
  details: null,
};

function makeSavedItem(status: SavedItemStatus): SavedItem {
  return {
    id: 40,
    user_id: 7,
    item_id: 12,
    status,
    saved_at: "2026-11-25T10:00:00Z",
    completed_at: status === "completed" ? "2026-11-25T11:00:00Z" : null,
    updated_at: "2026-11-25T11:00:00Z",
    catalog_item: {
      id: 12,
      category: "books",
      provider: "google_books",
      external_id: "book-12",
      title: "Test Book",
      description: null,
      image_url: null,
      year_or_date: "2025",
    },
  };
}

const ownReview: Review = {
  id: 5,
  user_id: 7,
  item_id: 12,
  rating: 4,
  review_text: "My earlier review",
  created_at: "2026-11-25T12:00:00Z",
  updated_at: "2026-11-25T12:00:00Z",
};

let savedItems: SavedItem[];
let itemImage: string | null;
let itemChanges: Record<string, unknown>;
let reviews: Review[];
let savedItemsError: Error | null;

function mockSession(userId: number | null) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      userId === null
        ? { ok: false, status: 401, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ user: { id: userId } }) },
    ),
  );
}

function callsTo(path: string, method = "GET") {
  return apiRequest.mock.calls.filter(
    (call) => call[0] === path && (call[1] ?? "GET") === method,
  );
}

describe("Item Detail page", () => {
  beforeEach(() => {
    savedItems = [];
    itemImage = null;
    itemChanges = {};
    reviews = [];
    savedItemsError = null;
    window.history.replaceState(null, "", "/items/books/book-12");
    Element.prototype.scrollIntoView = vi.fn();

    apiRequest.mockImplementation(
      async (path: string, method = "GET", body?: Record<string, unknown>) => {
        if (path === "/items/books/book-12") {
          return {
            data: { ...item, image_url: itemImage, ...itemChanges },
            request_id: "r1",
          };
        }
        if (path === "/reviews?item_id=12") return reviews;

        if (path === "/saved-items/" && method === "GET") {
          if (savedItemsError) throw savedItemsError;
          return savedItems;
        }

        if (path === "/saved-items/" && method === "POST") {
          const created = { ...makeSavedItem("planned"), item_id: body?.item_id as number };
          savedItems = [created];
          return created;
        }

        if (path === "/saved-items/40" && method === "PATCH") {
          const updated = makeSavedItem(body?.status as SavedItemStatus);
          savedItems = [updated];
          return updated;
        }

        if (path === "/reviews" && method === "POST") {
          return { ...ownReview, id: 6, rating: body?.rating as number, review_text: "Posted now" };
        }

        throw new Error("Unexpected request " + method + " " + path);
      },
    );
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("shows guests the save button and the login prompt without loading a list", async () => {
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByText("Test Book")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Save item to My Lists" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Log in" })).toBeInTheDocument();
    expect(callsTo("/saved-items/")).toHaveLength(0);
  });

  it("saves, completes, and posts a review without leaving the page", async () => {
    const user = userEvent.setup();
    mockSession(7);

    render(<ItemDetailPage />);

    await user.click(await screen.findByRole("button", { name: "Save item to My Lists" }));
    expect(callsTo("/saved-items/", "POST")[0][2]).toEqual({ item_id: 12 });

    const complete = await screen.findByRole("button", { name: "Mark as Completed" });
    expect(screen.getByText("Added to your Planned list.")).toBeInTheDocument();
    expect(
      await screen.findByText("Mark this item as completed to write a review."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Post review" })).toBeNull();

    await user.click(complete);

    expect(callsTo("/saved-items/40", "PATCH")[0][2]).toEqual({ status: "completed" });
    expect(await screen.findByRole("button", { name: "Post review" })).toBeInTheDocument();
    expect(
      screen.getByText("Marked as completed. You can now write a review below."),
    ).toBeInTheDocument();
    expect(callsTo("/saved-items/")).toHaveLength(1);

    await user.click(screen.getByLabelText("5"));
    await user.click(screen.getByRole("button", { name: "Post review" }));

    expect(await screen.findByText("Posted now")).toBeInTheDocument();
    expect(callsTo("/reviews", "POST")[0][2]).toMatchObject({ item_id: 12, rating: 5 });
    expect(screen.getByText("You have already reviewed this item.")).toBeInTheDocument();
  });

  it("shows the saved Planned status on first load", async () => {
    savedItems = [makeSavedItem("planned")];
    mockSession(7);

    render(<ItemDetailPage />);

    expect(await screen.findByRole("button", { name: "Mark as Completed" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save item to My Lists" })).toBeNull();
    expect(
      await screen.findByText("Mark this item as completed to write a review."),
    ).toBeInTheDocument();
  });

  it("shows an existing review with its controls for a completed item", async () => {
    savedItems = [makeSavedItem("completed")];
    reviews = [ownReview];
    mockSession(7);

    render(<ItemDetailPage />);

    expect(await screen.findByText("My earlier review")).toBeInTheDocument();
    expect(screen.getByText("This item is in your Completed list.")).toBeInTheDocument();
    expect(screen.getByText("You have already reviewed this item.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Post review" })).toBeNull();
  });

  it("scrolls to the review section when the link asks for it", async () => {
    savedItems = [makeSavedItem("completed")];
    mockSession(7);
    window.history.replaceState(null, "", "/items/books/book-12#reviews");

    render(<ItemDetailPage />);

    await screen.findByRole("button", { name: "Post review" });
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1));

    const target = vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0] as Element;
    expect(target.id).toBe("reviews");
  });

  it("does not scroll without the review anchor", async () => {
    savedItems = [makeSavedItem("completed")];
    mockSession(7);

    render(<ItemDetailPage />);

    await screen.findByRole("button", { name: "Post review" });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it("hides the review form and offers a retry when the list cannot be loaded", async () => {
    const user = userEvent.setup();
    savedItemsError = new Error("The server is unavailable");
    mockSession(7);

    render(<ItemDetailPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("The server is unavailable");
    expect(await screen.findByText(/couldn't check your list/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Post review" })).toBeNull();

    savedItemsError = null;
    savedItems = [makeSavedItem("completed")];
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("button", { name: "Post review" })).toBeInTheDocument();
    expect(screen.getByText("This item is in your Completed list.")).toBeInTheDocument();
  });

  function loadImage(image: HTMLElement, width: number, height: number) {
    Object.defineProperty(image, "naturalWidth", { value: width, configurable: true });
    Object.defineProperty(image, "naturalHeight", { value: height, configurable: true });
    fireEvent.load(image);
  }

  function layoutOf(element: HTMLElement) {
    return element.closest(".item-detail-body")?.getAttribute("data-layout");
  }

  it("links back to Discover when opened directly", async () => {
    mockSession(null);

    render(<ItemDetailPage />);

    expect(
      await screen.findByRole("link", { name: "← Back to Discover" }),
    ).toHaveAttribute("href", "/discover");
  });

  it("links back to the recommendation it was opened from, also after a refresh", async () => {
    window.history.replaceState(null, "", "/items/books/book-12?from=recommendations");
    mockSession(7);

    const view = render(<ItemDetailPage />);
    const back = await screen.findByRole("link", { name: "← Back to recommendations" });
    expect(back).toHaveAttribute("href", "/?recommended=books%3Abook-12#recommendations");

    // a refresh renders the page again from the same address
    view.unmount();
    render(<ItemDetailPage />);
    expect(
      await screen.findByRole("link", { name: "← Back to recommendations" }),
    ).toHaveAttribute("href", "/?recommended=books%3Abook-12#recommendations");
  });

  it("links back to the same Discover search, filters, and page", async () => {
    window.history.replaceState(
      null,
      "",
      "/items/books/book-12?from=discover&q=dune&category=books&author=Frank+Herbert&page=3",
    );
    mockSession(null);

    render(<ItemDetailPage />);

    expect(
      await screen.findByRole("link", { name: "← Back to Discover" }),
    ).toHaveAttribute("href", "/discover?q=dune&category=books&author=Frank+Herbert&page=3");
  });

  it("ignores unknown return places and keeps the review anchor working", async () => {
    window.history.replaceState(null, "", "/items/books/book-12?from=https://example.com#reviews");
    mockSession(null);

    render(<ItemDetailPage />);

    expect(
      await screen.findByRole("link", { name: "← Back to Discover" }),
    ).toHaveAttribute("href", "/discover");
    await waitFor(() => {
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    });
  });

  it("shows the category, title as the page heading, and one line of metadata", async () => {
    itemChanges = { details: { authors: ["Ada Writer", "Ben Writer"], publisher: "North" } };
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByRole("heading", { level: 1, name: "Test Book" })).toBeInTheDocument();
    expect(screen.getByText("Books")).toHaveClass("item-detail-eyebrow");
    expect(screen.getByText("Ada Writer, Ben Writer · 2025")).toHaveClass("item-detail-meta");
    expect(screen.getByText("Publisher").nextElementSibling).toHaveTextContent("North");
  });

  it("uses the city and attraction type for attractions", async () => {
    itemChanges = {
      category: "attractions",
      details: { city: "Paris", attraction_type: "Art Museum", latitude: 48.86 },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByText("Paris · Art Museum")).toBeInTheDocument();
  });

  it("hides the artwork until its size is known, then places tall art beside the text", async () => {
    itemImage = "https://example.com/cover.jpg";
    mockSession(null);

    render(<ItemDetailPage />);

    const image = await screen.findByRole("img", { name: "Test Book" });
    expect(layoutOf(image)).toBe("loading");

    loadImage(image, 300, 450);

    expect(layoutOf(image)).toBe("beside");
    expect(image.parentElement).toHaveStyle({ "--image-ratio": String(300 / 450) });
  });

  it("places square artwork beside the text", async () => {
    itemImage = "https://example.com/album.jpg";
    mockSession(null);

    render(<ItemDetailPage />);

    const image = await screen.findByRole("img", { name: "Test Book" });
    loadImage(image, 500, 500);

    expect(layoutOf(image)).toBe("beside");
  });

  it("places a wide photo above the text, whatever the category", async () => {
    itemImage = "https://example.com/panorama.jpg";
    mockSession(null);

    render(<ItemDetailPage />);

    const image = await screen.findByRole("img", { name: "Test Book" });
    loadImage(image, 1000, 450);

    expect(layoutOf(image)).toBe("wide");
  });

  it("shows a neutral placeholder when the artwork is missing or broken", async () => {
    itemImage = "https://example.com/broken.jpg";
    mockSession(null);

    render(<ItemDetailPage />);

    fireEvent.error(await screen.findByRole("img", { name: "Test Book" }));

    const fallback = screen.getByText("No image available");
    expect(screen.queryByRole("img", { name: "Test Book" })).toBeNull();
    expect(fallback.closest(".item-detail-placeholder")).not.toBeNull();
    expect(layoutOf(fallback)).toBe("beside");
  });

  it("labels the provider rating and says when there are no community ratings", async () => {
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByText("Google Books rating:")).toBeInTheDocument();
    expect(screen.getByText(/4\.50 \(10 ratings\)/)).toBeInTheDocument();
    expect(screen.getByText("No community ratings yet.")).toBeInTheDocument();
  });

  it("shows the community rating when there are reviews, and leaves out a missing provider rating", async () => {
    itemChanges = { source_rating: null, community_rating: 4.5, community_review_count: 2 };
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByText("InterestFinder community:")).toBeInTheDocument();
    expect(screen.getByText(/4\.50\/5 from 2 reviews/)).toBeInTheDocument();
    expect(screen.queryByText(/Google Books rating/)).toBeNull();
    expect(screen.queryByText("No community ratings yet.")).toBeNull();
  });
});
