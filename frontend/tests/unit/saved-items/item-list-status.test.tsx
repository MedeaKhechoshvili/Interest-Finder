import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createSavedItem,
  getSavedItems,
  resolveCatalogItemId,
  updateSavedItemStatus,
} = vi.hoisted(() => ({
  createSavedItem: vi.fn(),
  getSavedItems: vi.fn(),
  resolveCatalogItemId: vi.fn(),
  updateSavedItemStatus: vi.fn(),
}));

vi.mock("@/lib/saved-items", () => ({
  createSavedItem,
  getSavedItems,
  resolveCatalogItemId,
  updateSavedItemStatus,
}));

import ItemListStatus from "@/components/item-list-status";
import type { SavedItem } from "@/lib/saved-items";
import type { SavedItemState } from "@/lib/use-saved-item";

function makeSavedItem(status: "planned" | "completed"): SavedItem {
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

function makeState(overrides: Partial<SavedItemState> = {}): SavedItemState {
  return {
    savedItem: null,
    loading: false,
    reloading: false,
    known: true,
    error: "",
    setSavedItem: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  };
}

const itemProps = {
  itemId: 12,
  category: "books" as const,
  externalId: "book-12",
};

describe("ItemListStatus", () => {
  beforeEach(() => {
    resolveCatalogItemId.mockResolvedValue(12);
  });

  it("waits for the login session before showing a control", () => {
    render(<ItemListStatus {...itemProps} signedIn={null} saved={makeState()} />);

    expect(screen.getByRole("status")).toHaveTextContent("Checking your list...");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("waits for the saved record of a signed-in user", () => {
    render(
      <ItemListStatus
        {...itemProps}
        signedIn
        saved={makeState({ loading: true, known: false })}
      />,
    );

    expect(screen.getByText("Checking your list...")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the save button to guests", () => {
    render(<ItemListStatus {...itemProps} signedIn={false} saved={makeState({ known: false })} />);

    expect(
      screen.getByRole("button", { name: "Save item to My Lists" }),
    ).toHaveTextContent("Save to My Lists");
  });

  it("shows an error with a retry when the saved record cannot be loaded", async () => {
    const user = userEvent.setup();
    const saved = makeState({ known: false, error: "The server is unavailable" });

    const { rerender } = render(
      <ItemListStatus {...itemProps} signedIn saved={saved} />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("The server is unavailable");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(saved.reload).toHaveBeenCalledTimes(1);

    rerender(
      <ItemListStatus {...itemProps} signedIn saved={{ ...saved, reloading: true }} />,
    );

    expect(screen.getByRole("button", { name: "Retrying..." })).toBeDisabled();
  });

  it("passes a new save to the parent and keeps the message", async () => {
    const user = userEvent.setup();
    const record = makeSavedItem("planned");
    const saved = makeState();

    createSavedItem.mockResolvedValue(record);

    const { rerender } = render(
      <ItemListStatus {...itemProps} signedIn saved={saved} />,
    );

    await user.click(screen.getByRole("button", { name: "Save item to My Lists" }));

    expect(createSavedItem).toHaveBeenCalledWith(12);
    expect(saved.setSavedItem).toHaveBeenCalledWith(record);

    rerender(
      <ItemListStatus {...itemProps} signedIn saved={{ ...saved, savedItem: record }} />,
    );

    expect(screen.getByRole("button", { name: "Mark as Completed" })).toBeEnabled();
    expect(screen.getByText("Added to your Planned list.")).toBeInTheDocument();
  });

  it("explains when the item was already saved", async () => {
    const user = userEvent.setup();
    const record = makeSavedItem("completed");
    const saved = makeState();

    createSavedItem.mockRejectedValue(new Error("Item is already saved"));
    getSavedItems.mockResolvedValue([record]);

    const { rerender } = render(
      <ItemListStatus {...itemProps} signedIn saved={saved} />,
    );

    await user.click(screen.getByRole("button", { name: "Save item to My Lists" }));
    expect(saved.setSavedItem).toHaveBeenCalledWith(record);

    rerender(
      <ItemListStatus {...itemProps} signedIn saved={{ ...saved, savedItem: record }} />,
    );

    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("This item is already in your list.")).toBeInTheDocument();
  });

  it("marks a planned item as completed with the saved-record ID", async () => {
    const user = userEvent.setup();
    const completed = makeSavedItem("completed");
    const saved = makeState({ savedItem: makeSavedItem("planned") });
    let finish!: (value: SavedItem) => void;

    updateSavedItemStatus.mockImplementation(
      () => new Promise((resolve) => {
        finish = resolve;
      }),
    );

    const { rerender } = render(
      <ItemListStatus {...itemProps} signedIn saved={saved} />,
    );

    expect(screen.getByText("This item is in your Planned list.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mark as Completed" }));

    const pending = screen.getByRole("button", { name: "Updating..." });
    expect(pending).toBeDisabled();
    await user.click(pending);
    expect(updateSavedItemStatus).toHaveBeenCalledTimes(1);
    expect(updateSavedItemStatus).toHaveBeenCalledWith(40, "completed");

    finish(completed);

    await screen.findByText("Marked as completed. You can now write a review below.");
    expect(saved.setSavedItem).toHaveBeenCalledWith(completed);

    rerender(
      <ItemListStatus {...itemProps} signedIn saved={{ ...saved, savedItem: completed }} />,
    );

    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the error and reloads the record when completing fails", async () => {
    const user = userEvent.setup();
    const saved = makeState({ savedItem: makeSavedItem("planned") });

    updateSavedItemStatus.mockRejectedValue(new Error("Saved item not found"));

    render(<ItemListStatus {...itemProps} signedIn saved={saved} />);

    await user.click(screen.getByRole("button", { name: "Mark as Completed" }));

    expect(await screen.findByText("Saved item not found")).toBeInTheDocument();
    expect(saved.reload).toHaveBeenCalledTimes(1);
    expect(saved.setSavedItem).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Mark as Completed" })).toBeEnabled();
  });

  it("shows the completed state for a completed item", () => {
    render(
      <ItemListStatus
        {...itemProps}
        signedIn
        saved={makeState({ savedItem: makeSavedItem("completed") })}
      />,
    );

    expect(screen.getByText("This item is in your Completed list.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
