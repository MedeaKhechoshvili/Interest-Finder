import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    expect(image.closest(".item-detail-media")).toHaveStyle({
      "--image-ratio": String(300 / 450),
    });
  });

  it("frames a book cover as a hardcover, and only book covers", async () => {
    itemImage = "https://example.com/cover.jpg";
    mockSession(null);

    const { unmount } = render(<ItemDetailPage />);

    const cover = await screen.findByRole("img", { name: "Test Book" });
    expect(cover.parentElement).toHaveClass("item-detail-cover");
    unmount();

    itemChanges = { category: "movies" };
    render(<ItemDetailPage />);

    const poster = await screen.findByRole("img", { name: "Test Book" });
    expect(poster.closest(".item-detail-cover")).toBeNull();
    expect(poster.closest("figure")).toBeNull();
  });

  it("shows an attraction photo as a postcard with only a city postmark", async () => {
    itemImage = "https://example.com/louvre.jpg";
    itemChanges = {
      category: "attractions",
      title: "Louvre Museum",
      details: { city: "Paris", attraction_type: "Art Museum" },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    const photo = await screen.findByRole("img", { name: "Louvre Museum" });
    loadImage(photo, 1000, 420);

    const postcard = photo.closest("figure") as HTMLElement;
    expect(postcard).toHaveClass("item-detail-postcard");
    expect(postcard).toHaveAttribute("data-orientation", "landscape");
    expect(postcard.closest(".item-detail-cover")).toBeNull();

    // the title is the page heading, so the card does not repeat it
    expect(within(postcard).queryByText("Louvre Museum")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Louvre Museum" })).toBeInTheDocument();
    // the city is real text in the caption; the wavy lines are decoration only
    const city = within(postcard).getByText("Paris");
    expect(city.closest("figcaption")).not.toBeNull();
    expect(city.closest(".item-detail-postmark")).not.toBeNull();
    expect(postcard.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("lays attractions out in two columns with the ratings below", async () => {
    itemImage = "https://example.com/pantheon.jpg";
    itemChanges = {
      category: "attractions",
      title: "Pantheon",
      source_rating: null,
      details: { city: "Rome", attraction_type: "Temple" },
    };
    mockSession(null);

    const { unmount } = render(<ItemDetailPage />);

    const photo = await screen.findByRole("img", { name: "Pantheon" });
    loadImage(photo, 500, 403);
    const body = photo.closest(".item-detail-body") as HTMLElement;
    expect(body).toHaveAttribute("data-layout", "postcard");
    expect(body).toHaveAttribute("data-orientation", "landscape");

    // description and details sit beside the photo, ratings below both
    const info = body.querySelector(".item-detail-info") as HTMLElement;
    expect(within(info).getByRole("heading", { name: "Description" })).toBeInTheDocument();
    expect(within(info).getByRole("heading", { name: "Details" })).toBeInTheDocument();
    expect(within(info).queryByRole("heading", { name: "Ratings" })).toBeNull();
    const ratings = screen.getByRole("heading", { name: "Ratings" });
    expect(ratings.closest(".item-detail-below")).not.toBeNull();
    expect(screen.getByText("No ratings yet.")).toBeInTheDocument();
    unmount();

    // other categories keep the ratings beside the artwork
    itemChanges = { category: "movies" };
    render(<ItemDetailPage />);

    const poster = await screen.findByRole("img", { name: "Test Book" });
    loadImage(poster, 500, 403);
    expect(layoutOf(poster)).toBe("beside");
    expect(
      screen.getByRole("heading", { name: "Ratings" }).closest(".item-detail-info"),
    ).not.toBeNull();
  });

  it("links an attraction to a google maps search for its name and city", async () => {
    itemChanges = {
      category: "attractions",
      title: "Westminster Abbey",
      details: { city: "London", address: "London", latitude: 51.4994, longitude: -0.127367 },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    const link = await screen.findByRole("link", { name: /View on Google Maps/ });
    expect(link).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=Westminster%20Abbey%2C%20London",
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAccessibleName("View on Google Maps (opens in a new tab)");

    // an address that only repeats the city is left out, and the link sits under the city
    expect(screen.queryByText("Address")).toBeNull();
    const row = link.closest(".item-detail-facts > div") as HTMLElement;
    expect(within(row).getByText("City")).toBeInTheDocument();
    expect(within(row).getByText("London")).toBeInTheDocument();

    // latitude and longitude share one row
    const coordinates = screen.getByText("Coordinates").closest("div") as HTMLElement;
    expect(within(coordinates).getByText("51.4994, -0.127367")).toBeInTheDocument();
    expect(screen.queryByText("Latitude")).toBeNull();
    expect(screen.queryByText("Longitude")).toBeNull();
  });

  it("keeps a lone or empty coordinate in its own row", async () => {
    itemChanges = {
      category: "attractions",
      title: "Harbour Light",
      details: { city: "Bergen", latitude: 60.39, longitude: " " },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByText("Latitude")).toBeInTheDocument();
    expect(screen.getByText("60.39")).toBeInTheDocument();
    expect(screen.queryByText("Coordinates")).toBeNull();
  });

  it("keeps a real street address once and puts the link under it", async () => {
    itemChanges = {
      category: "attractions",
      title: "British Museum",
      details: {
        city: "London",
        address: "Great Russell St, Bloomsbury, London WC1B 3DG, UK, London",
      },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    const link = await screen.findByRole("link", { name: /View on Google Maps/ });
    const row = link.closest(".item-detail-facts > div") as HTMLElement;
    expect(within(row).getByText("Address")).toBeInTheDocument();
    expect(
      within(row).getByText("Great Russell St, Bloomsbury, London WC1B 3DG, UK"),
    ).toBeInTheDocument();
  });

  it("keeps an address that names the city only once", async () => {
    itemChanges = {
      category: "attractions",
      title: "Tower Bridge",
      details: { city: "London", address: "Tower Bridge Rd, London" },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByText("Tower Bridge Rd, London")).toBeInTheDocument();
  });

  it("searches by coordinates without a city, then by name alone", async () => {
    itemChanges = {
      category: "attractions",
      title: "Old Lighthouse",
      details: { city: " ", latitude: "43.5", longitude: -1.25 },
    };
    mockSession(null);

    const { unmount } = render(<ItemDetailPage />);

    expect(await screen.findByRole("link", { name: /View on Google Maps/ })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=43.5%2C-1.25",
    );
    unmount();

    // out of range or missing coordinates fall back to the name, in its own map row
    itemChanges = {
      category: "attractions",
      title: "Old Lighthouse",
      details: { latitude: 120, longitude: "" },
    };
    render(<ItemDetailPage />);

    const link = await screen.findByRole("link", { name: /View on Google Maps/ });
    expect(link).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=Old%20Lighthouse",
    );
    expect(within(link.closest(".item-detail-facts > div") as HTMLElement).getByText("Map")).toBeInTheDocument();
  });

  it("shows the map link even when an attraction has no details", async () => {
    itemChanges = { category: "attractions", title: "Hidden Garden", details: null };
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByRole("link", { name: /View on Google Maps/ })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=Hidden%20Garden",
    );
  });

  it("has no map link outside attractions", async () => {
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByRole("heading", { name: "Details" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Google Maps/ })).toBeNull();
  });

  it("stacks description, details, and ratings beside a portrait postcard", async () => {
    itemImage = "https://example.com/eiffel.jpg";
    itemChanges = {
      category: "attractions",
      title: "Eiffel Tower",
      source_rating: null,
      details: { city: "Paris", attraction_type: "Tower" },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    const photo = await screen.findByRole("img", { name: "Eiffel Tower" });
    loadImage(photo, 300, 600);
    const body = photo.closest(".item-detail-body") as HTMLElement;
    expect(body).toHaveAttribute("data-layout", "postcard");
    expect(body).toHaveAttribute("data-orientation", "portrait");

    const info = body.querySelector(".item-detail-info") as HTMLElement;
    const headings = within(info)
      .getAllByRole("heading")
      .map((heading) => heading.textContent);
    expect(headings).toEqual(["Description", "Details", "Ratings"]);
    expect(document.querySelector(".item-detail-below")).toBeNull();
    expect(screen.getByText("No ratings yet.")).toBeInTheDocument();
  });

  it("marks a tall attraction photo as portrait and leaves out a missing city", async () => {
    itemImage = "https://example.com/abbey.jpg";
    itemChanges = {
      category: "attractions",
      title: "Westminster Abbey",
      details: { city: "  ", attraction_type: "Abbey" },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    const photo = await screen.findByRole("img", { name: "Westminster Abbey" });
    loadImage(photo, 400, 800);

    const postcard = photo.closest("figure") as HTMLElement;
    expect(postcard).toHaveAttribute("data-orientation", "portrait");
    expect(layoutOf(photo)).toBe("postcard");
    expect(postcard.querySelector("figcaption")).toBeNull();
  });

  it("falls back to the plain placeholder when an attraction photo fails", async () => {
    itemImage = "https://example.com/broken.jpg";
    itemChanges = {
      category: "attractions",
      title: "Louvre Museum",
      details: { city: "Paris" },
    };
    mockSession(null);

    render(<ItemDetailPage />);

    fireEvent.error(await screen.findByRole("img", { name: "Louvre Museum" }));

    expect(screen.getByText("No image available")).toBeInTheDocument();
    expect(document.querySelector("figure.item-detail-postcard")).toBeNull();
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

  it("says there are no ratings at all when the provider has none either", async () => {
    itemChanges = { source_rating: null, source_rating_count: null };
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByText("No ratings yet.")).toBeInTheDocument();
    expect(screen.queryByText("No community ratings yet.")).toBeNull();
    expect(screen.queryByText(/Google Books rating/)).toBeNull();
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
    reviews = [ownReview, { ...ownReview, id: 6, user_id: 8, rating: 5 }];
    mockSession(null);

    render(<ItemDetailPage />);

    expect(await screen.findByText("InterestFinder community:")).toBeInTheDocument();
    expect(screen.getByText(/4\.50\/5 from 2 reviews/)).toBeInTheDocument();
    expect(screen.queryByText(/Google Books rating/)).toBeNull();
    expect(screen.queryByText("No community ratings yet.")).toBeNull();
  });

  it("updates the community rating as soon as a review is posted", async () => {
    const user = userEvent.setup();
    savedItems = [makeSavedItem("completed")];
    reviews = [{ ...ownReview, id: 6, user_id: 8, rating: 2 }];
    itemChanges = { community_rating: 2, community_review_count: 1 };
    mockSession(7);

    render(<ItemDetailPage />);

    expect(await screen.findByText(/2\.00\/5 from 1 review$/)).toBeInTheDocument();

    await user.click(await screen.findByLabelText("5"));
    await user.click(screen.getByRole("button", { name: "Post review" }));

    expect(await screen.findByText(/3\.50\/5 from 2 reviews/)).toBeInTheDocument();
  });

  it("goes back to no community ratings when the only review is deleted", async () => {
    const user = userEvent.setup();
    savedItems = [makeSavedItem("completed")];
    reviews = [ownReview];
    itemChanges = { community_rating: 4, community_review_count: 1 };
    mockSession(7);
    const fallback = apiRequest.getMockImplementation()!;
    apiRequest.mockImplementation(async (path: string, method = "GET", body?: Record<string, unknown>) =>
      path === "/reviews/5" && method === "DELETE" ? null : fallback(path, method, body),
    );

    render(<ItemDetailPage />);

    expect(await screen.findByText(/4\.00\/5 from 1 review$/)).toBeInTheDocument();
    // the rating comes with the item, the delete button only once the reviews load
    await user.click(await screen.findByRole("button", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Yes, delete" }));

    expect(await screen.findByText("No community ratings yet.")).toBeInTheDocument();
  });
});
