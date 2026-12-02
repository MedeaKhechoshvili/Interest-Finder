
"use client";

import { useEffect, useState } from "react";
import {
  createSavedItem,
  getSavedItems,
  resolveCatalogItemId,
  type CatalogCategory,
} from "@/lib/saved-items";

export interface SaveButtonProps {
  itemId: number | null;
  category: CatalogCategory;
  externalId: string;
  isSaved?: boolean;
  onSavedChange?: (isSaved: boolean) => void;
}

export default function SaveButton({
  itemId,
  category,
  externalId,
  isSaved,
  onSavedChange,
}: SaveButtonProps) {
  const [savedLocally, setSavedLocally] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const saved = Boolean(isSaved || savedLocally);

  // On the Details page, check whether this item is already saved.
  // Discover supplies isSaved itself, so it does not need another request.
  useEffect(() => {
    if (isSaved !== undefined) return;

    let active = true;

    getSavedItems()
      .then((items) => {
        if (!active) return;

        const alreadySaved = items.some(
          (savedItem) =>
            savedItem.catalog_item.category === category &&
            savedItem.catalog_item.external_id === externalId
        );

        if (alreadySaved) {
          setSavedLocally(true);
        }
      })
      .catch(() => {
        // A failed saved-items lookup should not prevent viewing the item.
      });

    return () => {
      active = false;
    };
  }, [isSaved, category, externalId]);

  async function handleSave() {
    if (saving || saved) return;

    setSaving(true);
    setMessage("");

    try {
      const catalogItemId = await resolveCatalogItemId(
        itemId,
        category,
        externalId
      );

      let alreadySaved = false;

      try {
        await createSavedItem(catalogItemId);
      } catch (error) {
        const isDuplicate =
          error instanceof Error && /already saved/i.test(error.message);

        if (!isDuplicate) throw error;

        const currentItems = await getSavedItems();

        if (
          !currentItems.some(
            (item) =>
              item.item_id === catalogItemId ||
              (item.catalog_item.category === category &&
                item.catalog_item.external_id === externalId)
          )
        ) {
          throw error;
        }

        alreadySaved = true;
      }

      setSavedLocally(true);
      onSavedChange?.(true);

      setMessage(
        alreadySaved
          ? "This item is already in your list."
          : "Added to your Planned list."
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "We couldn't save this item. Please try again."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="save-control">
      <button
        type="button"
        className={saved ? "save-button is-saved" : "save-button"}
        onClick={handleSave}
        disabled={saving || saved}
        aria-pressed={saved}
        aria-label={saved ? "Item saved to My Lists" : "Save item to My Lists"}
      >
        {saving ? "Saving…" : saved ? "Saved" : "Save to My Lists"}
      </button>

      <p className="save-button-message" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
