# Sivan's My Lists implementation

This project includes the My Lists frontend feature and a backward-compatible backend response enhancement so the frontend can display catalog details instead of only internal item numbers.

The frontend integration also supports displaying saved-item status in Discover and returning users to the page they came from when navigating to an Item Details page.

## What the feature does

- Protects `/my-lists` with the existing session check.
- Shows the current user's Planned and Completed saved items.
- Displays catalog title, category, optional description, optional year/date, and optional image.
- Lets the user change Planned/Completed status and remove a saved record.
- Provides loading, empty, error, and operation feedback.
- Provides a reusable Save Button for other frontend feature pages.
- Displays a Saved status for items in Discover that are already in the user's saved list.
- Allows navigation to an item's Detail page from My Lists
- Preserves the originating page when navigating to Item Details:
  - Opening an item from My Lists allows the user to return to My Lists.
  - Opening an item from Discover allows the user to return to Discover.

## Backend response enhancement

The saved-items GET, POST, and PATCH endpoints include a nested `catalog_item` object in each response. It contains the internal catalog ID, category, provider, external provider ID, title, description, image URL, and year/date. Existing saved-record fields remain unchanged, including `id`, `item_id`, `status`, and timestamps.

The distinction between identifiers is important:

- `catalog_item.id` and `item_id` identify the catalog item.
- `id` on the outer response identifies the user's saved record.
- PATCH and DELETE continue to use the saved-record ID in the URL.

The change uses the existing `SavedItem.catalog_item` SQLAlchemy relationship. It does not add or change database columns, tables, or constraints, so it does not require a database migration. The GET and PATCH queries eager-load the catalog relationship to avoid making one extra query for every saved row.

## Frontend/API contract

The Next.js `/api/backend` route forwards backend response JSON without reshaping it. `frontend/src/lib/saved-items.ts` defines the matching `SavedCatalogItem` and `SavedItem` TypeScript interfaces. The My Lists component reads display fields from `item.catalog_item`.

The reusable Save Button sends the internal numeric catalog ID in the POST body. If a caller only has a provider ID, it first calls the existing catalog detail endpoint to resolve the internal ID.

The Save Button can also check whether an item is already saved. Saved-item matching uses the catalog category and external provider ID, allowing the frontend to recognize the same catalog item across pages.

### Discover Integration

The Discover page integrates with the My Lists feature through the reusable SaveButton component.

- Users can save catalog items directly from Discover.
- Items already saved by the user display a Saved state.
- Saved-item status is determined using the item's category and external provider ID.
- Saved-item information is loaded separately from catalog search results.
- If the saved-items lookup fails, Discover results remain available.
- Saving an item updates its button state without requiring the user to navigate away from Discover.

The existing catalog search, filtering, pagination, and retry behavior remain intact.

### Item Details Navigation

The Item Details page preserves the user's originating page when navigating back.

- Opening an item from My Lists adds `?from=my-lists` to the Details URL.
- Opening an item from Discover adds `?from=discover` to the Details URL.
- The Details page reads the `from` query parameter to determine the appropriate Back link.
- Items opened from My Lists return to `/my-lists`.
- Items opened from Discover return to `/discover`.
- The default navigation behavior remains Back to Discover when no supported origin parameter is provided.

## Files in this feature

### Backend

- `src/app/api/v1/saved_items.py`
- `src/app/schemas/saved_item.py`
- `tests/test_saved_items.py`
- `tests/test_my_lists_workflow.py`
- `scripts/create_test_catalog_item.py`
- `openapi.yaml`
- `docs/saved-items-api.md`

### Frontend

- `frontend/src/app/my-lists/page.tsx`
- `frontend/src/app/items/[category]/[externalId]/page.tsx`
- `frontend/src/app/globals.css`
- `frontend/src/components/my-lists-client.tsx`
- `frontend/src/components/save-button.tsx`
- `frontend/src/components/item-card.tsx`
- `frontend/src/components/discover/discover-results.tsx`
- `frontend/src/lib/saved-items.ts`
- `frontend/src/lib/catalog.ts`
- `frontend/tests/unit/saved-items/saved-items.test.ts`
- `frontend/tests/unit/saved-items/save-button.test.tsx`
- `frontend/tests/unit/saved-items/my-lists-client.test.tsx`

## Testing

Run the My Lists frontend unit/component tests from `frontend/`:

```powershell
npm.cmd test -- tests/unit/saved-items
```

The three feature test files cover API helper validation and ID resolution, Save Button behavior, and the Planned/Completed My Lists interface, including loading, empty, error, status-change, and deletion behavior.

Run all frontend unit/component tests and the configured coverage thresholds:

```powershell
npm.cmd test
npm.cmd run test:coverage
```

Run backend tests and validate the OpenAPI specification from the repository root:

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe scripts/export_openapi.py --check
```

### Additional integration checks

When testing the Discover and Item Details integrations, verify the following:

1. Save an item and confirm that it appears in the Planned list.
2. Open Discover and confirm that the saved item displays a Saved status.
3. Refresh Discover and confirm that the saved status remains visible.
4. Open an Item Details page from My Lists and confirm that its Back link returns to My Lists.
5. Open an Item Details page from Discover and confirm that its Back link returns to Discover.
6. Confirm that saving, changing status, and removing items still work from My Lists.

For complete environment setup, browser integration tests, manual testing, and pull request checks, see the repository [testing guide](../TESTING.md). The broader frontend test instructions are in [UNIT_TESTS.md](../frontend/UNIT_TESTS.md) and [INTEGRATION_TESTS.md](../frontend/INTEGRATION_TESTS.md).

Test results are environment-dependent. Record the actual command output from the current branch when preparing a pull request; do not treat a test file's presence or a previous run as evidence that the current version passes.