"use client";

import { useId, useRef, useState } from "react";
import { Bookmark } from "lucide-react";
import { useAuthPrompt } from "@/components/auth-prompt";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import {
  createSavedItem,
  resolveCatalogItemId,
  type CatalogCategory,
} from "@/lib/saved-items";
import "./bookmark-button.css";

export interface BookmarkItem {
  // the local catalog id, which is null until the item has been stored
  id?: number | null;
  category: CatalogCategory;
  external_id: string;
  title: string;
}

interface BookmarkButtonProps {
  item: BookmarkItem;
  // true when the signed in user already has this item in My Lists
  saved: boolean;
  // called after the item is in My Lists, including when it already was
  onSaved?: () => void;
  // where a guest comes back to after logging in
  returnTo?: string;
}

// the bookmark on home and discover cards, which saves to the planned list
export default function BookmarkButton(props: BookmarkButtonProps) {
  const { requireAuth, signedIn } = useAuthPrompt();
  const hydrated = useHydrated();
  const descriptionId = useId();
  const [savedHere, setSavedHere] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  // a second click can arrive before react shows the button as busy
  const busy = useRef(false);
  const saved = props.saved || savedHere;

  let description = "Log in to save items.";
  if (signedIn) {
    description = "Save to your Planned list.";
  }
  if (saved) {
    description = "Saved in My Lists.";
  }

  async function handleClick() {
    // guests see the shared login prompt and come back here afterward
    if (!requireAuth(props.returnTo ?? "/")) {
      return;
    }
    if (busy.current || saved) {
      return;
    }

    busy.current = true;
    setSaving(true);
    setMessage("");

    try {
      // saving needs the local catalog id, not the provider id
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
        if (!(error instanceof Error) || !/already saved/i.test(error.message)) {
          throw error;
        }
        result = "This item is already in your list.";
      }

      setSavedHere(true);
      setMessage(result);
      if (props.onSaved) {
        props.onSaved();
      }
    } catch (error) {
      if (error instanceof Error && error.message) {
        setMessage(error.message);
      } else {
        setMessage("We could not save this item. Please try again.");
      }
    } finally {
      busy.current = false;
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
      messageClass = "home-save-message";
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
        className="home-bookmark"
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
