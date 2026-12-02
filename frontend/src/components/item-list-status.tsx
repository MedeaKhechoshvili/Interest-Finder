"use client";

import { useState } from "react";

import SaveButton from "@/components/save-button";
import {
  updateSavedItemStatus,
  type CatalogCategory,
} from "@/lib/saved-items";
import type { SavedItemState } from "@/lib/use-saved-item";

export interface ItemListStatusProps {
  itemId: number | null;
  category: CatalogCategory;
  externalId: string;
  /** null while the login session is still being checked */
  signedIn: boolean | null;
  saved: SavedItemState;
}

// shows save, mark as completed, or the completed state on item detail
export default function ItemListStatus({
  itemId,
  category,
  externalId,
  signedIn,
  saved,
}: ItemListStatusProps) {
  const [updating, setUpdating] = useState(false);
  const [message, setMessage] = useState("");

  async function handleComplete() {
    const savedItem = saved.savedItem;

    if (!savedItem || updating) return;

    setUpdating(true);
    setMessage("");

    try {
      const updated = await updateSavedItemStatus(savedItem.id, "completed");

      saved.setSavedItem(updated);
      setMessage("Marked as completed. You can now write a review below.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "We couldn't update this item. Please try again.",
      );
      // the record may have changed elsewhere, so read it again
      saved.reload();
    } finally {
      setUpdating(false);
    }
  }

  if (signedIn === null || (signedIn && saved.loading)) {
    return (
      <div className="save-control">
        <p role="status">Checking your list...</p>
      </div>
    );
  }

  if (signedIn && !saved.known && saved.error) {
    return (
      <div className="save-control">
        <p role="alert">{saved.error}</p>
        <button
          type="button"
          onClick={saved.reload}
          disabled={saved.reloading}
        >
          {saved.reloading ? "Retrying..." : "Try again"}
        </button>
      </div>
    );
  }

  const savedItem = saved.savedItem;

  if (!savedItem) {
    return (
      <SaveButton
        itemId={itemId}
        category={category}
        externalId={externalId}
        onSaved={(record, alreadySaved) => {
          saved.setSavedItem(record);
          setMessage(
            alreadySaved
              ? "This item is already in your list."
              : "Added to your Planned list.",
          );
        }}
      />
    );
  }

  if (savedItem.status === "planned") {
    return (
      <div className="save-control">
        <button
          type="button"
          onClick={() => void handleComplete()}
          disabled={updating}
        >
          {updating ? "Updating..." : "Mark as Completed"}
        </button>
        <p role="status" aria-live="polite">
          {message || "This item is in your Planned list."}
        </p>
      </div>
    );
  }

  return (
    <div className="save-control">
      <p className="font-semibold">Completed</p>
      <p role="status" aria-live="polite">
        {message || "This item is in your Completed list."}
      </p>
    </div>
  );
}
