"use client";

import { useCallback, useEffect, useState } from "react";

import {
  findSavedItem,
  getSavedItems,
  type CatalogCategory,
  type SavedItem,
} from "@/lib/saved-items";

interface SavedItemTarget {
  itemId: number | null;
  category: CatalogCategory;
  externalId: string;
}

interface LoadedState {
  key: string;
  version: number;
  savedItem: SavedItem | null;
  known: boolean;
  error: string;
}

export interface SavedItemState {
  savedItem: SavedItem | null;
  /** true until the first answer for this item arrives */
  loading: boolean;
  /** true while a later reload is still running */
  reloading: boolean;
  /** true once the backend has answered successfully for this item */
  known: boolean;
  error: string;
  setSavedItem: (savedItem: SavedItem | null) => void;
  reload: () => void;
}

// loads the signed-in user's saved record for one catalog item
export function useSavedItem(
  target: SavedItemTarget | null,
  signedIn: boolean,
): SavedItemState {
  const itemId = target?.itemId ?? null;
  const category = target?.category ?? null;
  const externalId = target?.externalId ?? null;
  const key =
    signedIn && category && externalId !== null
      ? category + ":" + externalId
      : null;

  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (key === null || category === null || externalId === null) return;

    let cancelled = false;

    getSavedItems()
      .then((savedItems) => {
        if (cancelled) return;

        setLoaded({
          key,
          version,
          savedItem: findSavedItem(savedItems, itemId, category, externalId),
          known: true,
          error: "",
        });
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;

        const message =
          loadError instanceof Error
            ? loadError.message
            : "We couldn't check your list. Please try again.";

        // keep the last good answer so a failed reload does not hide it
        setLoaded((previous) =>
          previous?.key === key
            ? { ...previous, version, error: message }
            : { key, version, savedItem: null, known: false, error: message },
        );
      });

    return () => {
      cancelled = true;
    };
  }, [key, version, itemId, category, externalId]);

  const current = key !== null && loaded?.key === key ? loaded : null;

  const setSavedItem = useCallback(
    (savedItem: SavedItem | null) => {
      if (key === null) return;

      setLoaded({ key, version, savedItem, known: true, error: "" });
    },
    [key, version],
  );

  const reload = useCallback(() => {
    setVersion((value) => value + 1);
  }, []);

  return {
    savedItem: current?.savedItem ?? null,
    loading: key !== null && current === null,
    reloading: current !== null && current.version !== version,
    known: current?.known ?? false,
    error: current?.error ?? "",
    setSavedItem,
    reload,
  };
}
