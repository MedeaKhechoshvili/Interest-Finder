# Home unit tests

Owner: Medea.

- `home-data.test.ts`: response validation, row selection, detail links, image
  URLs, rating scales, and card metadata.
- `home-components.test.tsx`: loading, partial, empty, and error states, retry,
  search and category links, image fallback, horizontal popular cards with
  the bookmark beside the category and artwork framed by shape, the guest
  bookmark prompt, and saving from the bookmark (success, already saved,
  errors, and saved state).
- Recommended for You: the guest prompt, the new account empty state, no
  matches, suggestions with reasons, reloading after a save or when the tab
  returns, a separate error with retry, title, artwork, and Explore links
  that remember home, and focus returning to the opened card or the heading.

API responses are mocked. See [the team testing guide](../../README.md) for
commands and shared rules.
