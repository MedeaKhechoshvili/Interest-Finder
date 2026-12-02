import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AuthPromptProvider } from "@/components/auth-prompt";
import DiscoverSaveButton from "@/components/discover/discover-save-button";
import { createSavedItem, resolveCatalogItemId } from "@/lib/saved-items";
import type { SavedItem } from "@/lib/saved-items";
import { makeItem } from "./fixtures";

vi.mock("@/lib/saved-items", function () {
  return {
    createSavedItem: vi.fn(),
    resolveCatalogItemId: vi.fn(),
  };
});
vi.mock("next/link", function () {
  return {
    default: function Link(props: React.ComponentProps<"a">) {
      return <a {...props} />;
    },
  };
});

const create = vi.mocked(createSavedItem);
const resolve = vi.mocked(resolveCatalogItemId);

function renderButton(signedIn: boolean, saved = false) {
  return render(
    <AuthPromptProvider signedIn={signedIn}>
      <DiscoverSaveButton
        item={makeItem({ id: null, external_id: "550" })}
        saved={saved}
      />
    </AuthPromptProvider>,
  );
}

function saveButton() {
  return screen.getByRole("button", { name: "Save Fight Club" });
}

beforeEach(function () {
  create.mockReset();
  resolve.mockReset();
});

describe("discover save button for guests", function () {
  it("opens the login prompt and goes to home after logging in", async function () {
    renderButton(false);
    expect(saveButton()).toHaveAccessibleDescription("Log in to save items.");

    await userEvent.click(saveButton());

    expect(
      screen.getByRole("dialog", { name: "Join InterestFinder" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Log In" })).toHaveAttribute(
      "href",
      "/login?next=%2F",
    );
    expect(
      screen.getByRole("link", { name: "Create Account" }),
    ).toHaveAttribute("href", "/register?next=%2F");
    expect(resolve).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("does not announce a saved state or show a status region", function () {
    renderButton(false);
    expect(saveButton()).not.toHaveAttribute("aria-pressed");
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("discover save button for signed in users", function () {
  it("looks up the local id, saves the item, and fills the bookmark", async function () {
    resolve.mockResolvedValue(42);
    create.mockResolvedValue({} as SavedItem);
    renderButton(true);
    expect(saveButton()).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(saveButton());

    expect(resolve).toHaveBeenCalledWith(null, "movies", "550");
    expect(create).toHaveBeenCalledWith(42);
    expect(
      await screen.findByText("Added to your Planned list."),
    ).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute("aria-pressed", "true");
    expect(saveButton()).toBeDisabled();
    expect(saveButton()).toHaveAccessibleDescription("Saved in My Lists.");
  });

  it("treats an item that is already saved as saved", async function () {
    resolve.mockResolvedValue(42);
    create.mockRejectedValue(new Error("Item is already saved."));
    renderButton(true);

    await userEvent.click(saveButton());

    expect(
      await screen.findByText("This item is already in your list."),
    ).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute("aria-pressed", "true");
  });

  it("shows the error and lets the user try again", async function () {
    resolve.mockRejectedValue(
      new Error("The catalog could not provide an internal ID for this item."),
    );
    renderButton(true);

    await userEvent.click(saveButton());

    expect(
      await screen.findByText(
        "The catalog could not provide an internal ID for this item.",
      ),
    ).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute("aria-pressed", "false");
    expect(saveButton()).toBeEnabled();
  });

  it("uses a general message when the error has none", async function () {
    resolve.mockRejectedValue("network down");
    renderButton(true);

    await userEvent.click(saveButton());

    expect(
      await screen.findByText("We could not save this item. Please try again."),
    ).toBeInTheDocument();
  });

  it("shows items already in My Lists as saved without saving again", function () {
    renderButton(true, true);
    expect(saveButton()).toHaveAttribute("aria-pressed", "true");
    expect(saveButton()).toBeDisabled();
    expect(create).not.toHaveBeenCalled();
  });

  it("ignores extra clicks while a save is in progress", async function () {
    let finish: (value: number) => void = function () {};
    resolve.mockReturnValue(
      new Promise(function (resolveId) {
        finish = resolveId;
      }),
    );
    create.mockResolvedValue({} as SavedItem);
    renderButton(true);

    await userEvent.click(saveButton());
    expect(saveButton()).toBeDisabled();
    expect(saveButton()).toHaveAttribute("aria-busy", "true");

    finish(42);
    await screen.findByText("Added to your Planned list.");
    expect(create).toHaveBeenCalledTimes(1);
  });
});
