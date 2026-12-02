import {
  discoverUrl,
  isCategory,
  itemHref,
  readDiscoverParams,
} from "@/lib/catalog";
import type { CatalogItem, DiscoverParams } from "@/lib/catalog";

// where item detail pages send people back to

type ItemLink = Pick<CatalogItem, "category" | "external_id">;

export interface DetailReturn {
  href: string;
  label: string;
}

// the id of the recommendations section on home
export const recommendationsAnchor = "recommendations";
// home reads this to put focus back on the card that was opened
export const returnItemParam = "recommended";

const discoverReturn: DetailReturn = {
  href: "/discover",
  label: "Back to Discover",
};

export function returnItemKey(item: { category: string; external_id: string }) {
  return item.category + ":" + item.external_id;
}

// the detail page of a recommended item remembers it came from home
export function recommendationDetailHref(item: ItemLink) {
  return itemHref(item) + "?from=recommendations";
}

// the detail page of a discover result keeps the search it came from
export function discoverDetailHref(item: ItemLink, params: DiscoverParams) {
  const search = new URLSearchParams({ from: "discover" });
  const discover = discoverUrl(params).split("?")[1];

  if (discover) {
    for (const [key, value] of new URLSearchParams(discover)) {
      search.set(key, value);
    }
  }

  return itemHref(item) + "?" + search.toString();
}

// only home and discover are accepted, so the link never leaves the app
export function getDetailReturn(
  search: URLSearchParams | null,
  item: { category: string; external_id: string },
): DetailReturn {
  const from = search ? search.get("from") : null;

  if (from === "recommendations" && isCategory(item.category)) {
    const home = new URLSearchParams();
    home.set(returnItemParam, returnItemKey(item));
    return {
      href: "/?" + home.toString() + "#" + recommendationsAnchor,
      label: "Back to recommendations",
    };
  }

  if (from === "discover" && search) {
    const values: Record<string, string> = {};

    for (const [key, value] of search) {
      if (key !== "from") {
        values[key] = value;
      }
    }

    return {
      href: discoverUrl(readDiscoverParams(values)),
      label: "Back to Discover",
    };
  }

  return discoverReturn;
}
