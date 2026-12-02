"use client";

import { useId, useState } from "react";
import { Bookmark } from "lucide-react";
import { useAuthPrompt } from "@/components/auth-prompt";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import { createSavedItem, resolveCatalogItemId } from "@/lib/saved-items";
import type { CatalogItem } from "@/lib/catalog";

interface DiscoverSaveButtonProps {
  item: CatalogItem;
  // true when the signed in user already has this item in My Lists
  saved: boolean;
}

// a bookmark that saves a search result to the planned list, like home's
export default function DiscoverSaveButton(props: DiscoverSaveButtonProps) {
  const { requireAuth, signedIn } = useAuthPrompt();
  const hydrated = useHydrated();
  const descriptionId = useId();
  const [savedHere, setSavedHere] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const saved = props.saved || savedHere;

  let description = "Log in to save items.";

  if (signedIn) {
    description = "Save to your Planned list.";
  }

  if (saved) {
    description = "Saved in My Lists.";
  }

  async function handleClick() {
    // guests see the shared login prompt and go to home after logging in
    if (!requireAuth("/")) {
      return;
    }

    if (saving || saved) {
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      // search results usually have no local id yet, so it is looked up first
      const itemId = await resolveCatalogItemId(
        props.item.id,
        props.item.category,
        props.item.external_id,
      );
      let result = "Added to your Planned list.";

      try {
        await createSavedItem(itemId);
      } catch (error) {
        // the backend answers with a conflict when the item is already saved
        if (
          !(error instanceof Error) ||
          !/already saved/i.test(error.message)
        ) {
          throw error;
        }

        result = "This item is already in your list.";
      }

      setSavedHere(true);
      setMessage(result);
    } catch (error) {
      if (error instanceof Error && error.message) {
        setMessage(error.message);
      } else {
        setMessage("We could not save this item. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  }

  let pressed;

  if (signedIn) {
    pressed = saved;
  }

  // only signed in users can save, so guests do not get an empty status region
  let status = null;

  if (signedIn) {
    let messageClass = "sr-only";

    if (message) {
      messageClass = "item-card-save-message";
    }

    status = (
      <p className={messageClass} role="status">
        {message}
      </p>
    );
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="item-card-save"
        aria-label={"Save " + props.item.title}
        title={description}
        aria-describedby={descriptionId}
        aria-pressed={pressed}
        aria-busy={saving}
        disabled={!hydrated || saving || saved}
        onClick={handleClick}
      >
        <Bookmark aria-hidden="true" fill={saved ? "currentColor" : "none"} />
      </Button>
      <span id={descriptionId} className="sr-only">
        {description}
      </span>
      {status}
    </>
  );
}
