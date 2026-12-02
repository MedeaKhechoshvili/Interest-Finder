# Discover integration tests

Owner: Nathan.

`discover.spec.ts` runs four scenarios, on desktop and mobile, against the real
Next.js and FastAPI test servers and the shared catalog test data:

1. Searching through the real `/items` endpoint, with the proxy's results matching
   FastAPI's, and cards linking to Detail.
2. The category and search kept in the URL, the category's filter, and the back
   button restoring the earlier search.
3. The no-results message.
4. Saving with a card's bookmark: the guest login prompt, a real login that goes
   to Home, saving from Discover, the item in My Lists, and the saved bookmark on
   the next search.

Run only these tests from `frontend/`:

```bash
npx playwright test tests/integration/discover
```

See [the team testing guide](../../README.md) for commands and shared rules.
