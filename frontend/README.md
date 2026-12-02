# InterestFinder frontend

The Next.js frontend for InterestFinder uses TypeScript, Tailwind CSS, and shadcn/ui. Frontend files live in `frontend/`; the FastAPI backend lives in the repository root's `src/` directory. Forms use separate, readable components. Vitest unit/component tests and Playwright integration tests are included.

This project was created with the official starter:

```bash
npx create-next-app@latest frontend-standart --typescript --tailwind --eslint --app --src-dir --use-npm --disable-git --no-agent-feedback --import-alias '@/*' --yes
```

The starter's demo, online fonts, caching options, and example images were
removed. The `server-only` dependency prevents backend helpers from being
imported into browser code. The official shadcn CLI supplies the shared UI
components and their Radix dependencies. ESLint, which the starter included,
is not used for now because it does not support TypeScript 7 yet (see
[Build and check types](#build-and-check-types)).

## Versions

Exact versions are pinned in `package.json` and `package-lock.json`:

| Tool | Version |
| --- | --- |
| Node.js | 26.13.1 (recorded in `.nvmrc`; `engines` accepts `>=26.13.1 <27`) |
| npm | 12.2.3 (recorded in `packageManager`) |
| Next.js | 16.4.6 |
| React and React DOM | 19.3.1 |
| TypeScript | 7.0.2 |
| Tailwind CSS | 4.3.5 (loaded through `@tailwindcss/turbopack`) |
| shadcn CLI / radix-ui | 4.23.1 / 1.8.1 |
| Vitest | 5.1.2 |
| Playwright | 1.65.1 |

## Run the frontend and backend

Install Node.js 26.13.1, which includes npm 12.2.3. Open a terminal in the cloned
Interest-Finder repository root, then run:

```bash
cd frontend
npm ci
npm run dev
```

If your installed npm is a different version, run the lock-file install with the
recorded one instead: `npx --yes npm@12.2.3 ci`.

Open http://localhost:3000/login. Next.js regenerates its build and type files.

The frontend defaults to the backend at http://127.0.0.1:8000/api/v1. Login,
registration, and data operations need FastAPI running too.

Open a **separate terminal in the repository root**, not in `frontend/`.
Follow the [root README](../README.md#backend-development) for first-time backend
installation and private environment configuration. If the backend is already
configured, start it with uv (the same command on Windows, macOS, and Linux):

```powershell
uv run uvicorn app.main:app --reload --app-dir src
```

For a different backend address or frontend port, create `frontend/.env.local`
from the frontend example and edit `BACKEND_API_URL` and `APP_ORIGIN`. Run the
following commands inside `frontend/`, and only copy the example if you do not
already have a configured `.env.local`.

On Linux/macOS:

```bash
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

If port 3000 is occupied, set `APP_ORIGIN=http://localhost:3001` and run
`npm run dev -- --port 3001`.

The frontend folder contains source code, configuration, the dependency lock
file, UI license notices, and the frontend work division. Keep dependencies,
build output, caches, and private environment files out of commits.

## What is included

- Responsive login and registration forms using shadcn inputs and buttons.
- Name, email, password confirmation, and terms acceptance.
- Visible form errors, success/session messages, and loading buttons.
- A "Forgot Password?" dialog explaining that password reset is not available yet.
- Real FastAPI registration and login.
- A protected account page, session restoration on reload, and logout.
- A responsive header with a mobile menu sheet and a shared footer.
- A shared guest login prompt (`useAuthPrompt().requireAuth()`) for private actions.
- A small backend proxy and browser API helper for feature pages.
- Basic loading, error, and missing-page screens.
- A Home page with search, category links, and two rows of featured items from
  `GET /api/v1/home`, with loading, partial, empty, and error states.

Home's search box and category links open `/discover?q=...` and
`/discover?category=...`. Each card links to `/items/{category}/{external_id}`,
the Detail route. A guest who clicks a card's bookmark sees the login prompt and
returns to Home after logging in. For signed-in users the bookmark saves the item
to their Planned list, using the shared helpers in `src/lib/saved-items.ts`
(the same ones as the Save button on Detail). Items already in the user's lists
show a filled bookmark when Home loads.

The other pages are built by their feature owners and are all on `main`:

- **Discover** (Nathan): search, category filters, category-specific filters,
  pagination, and shared item cards. Search, category, filters, and page are kept
  in the URL. Each card has a bookmark that works like Home's: guests see the
  login prompt and return to Home after logging in, signed-in users save the
  item to their Planned list, and items already in My Lists show a filled
  bookmark.
- **Detail** (Bishal): `/items/{category}/{external_id}` with the item's
  description, ratings, details, the Save button, and the review panel.
- **My Lists** (Sivan): protected Planned and Completed lists with status
  changes and removal, plus the shared Save button and saved-items helpers.
- **Reviews** (Yousuf): the review panel on Detail lists reviews and lets the
  author create, edit, and delete their own review.

Terms and privacy text are provisional project copy.

### Known gaps

These are planned for the final project. Each one was checked in the code.

| Gap | Owner |
| --- | --- |
| Detail's Save button starts as "Save to My Lists" even when the item is already saved | Bishal, Sivan |
| My Lists titles do not link to Detail, so there is no direct way to write a review from My Lists | Sivan |
| The review form appears before an item is completed (the backend correctly refuses the review) | Yousuf |
| Detail's community rating and review count do not refresh after a review changes | Yousuf, Bishal |
| The review components and the Detail page have no unit tests yet | Yousuf, Bishal |
| The combined workflow test saves, completes, and reviews through API requests instead of clicking through the pages | Yousuf (combined workflow) |
| A few small text colors on Home are below the WCAG AA contrast ratio (mobile "View all" links, category labels, rating numbers) | Medea |
| Movies, books, and attractions need provider API keys; music works without one | Team decision for the final project |

### Guest login prompt

Feature pages call `requireAuth(returnPath)` before a private action such as
saving or reviewing. For a signed-in user it returns `true` and the action
continues. For a guest it returns `false` and opens the shared "Join
InterestFinder" dialog, whose Log In and Create Account links return to
`returnPath` afterward. Unsafe or external return paths are replaced with
`/account`. The prompt is only a convenience: FastAPI still checks the session
and record ownership for every private request.

`/auth-prompt-demo` shows the prompt and is used by the integration tests. It
only exists under `npm run dev`; production builds return "not found" for it.

### Form hydration

The login and registration forms stay disabled until React has hydrated them
(`src/lib/use-hydrated.ts`). Before this, a fast user or browser test could type
into the server-rendered fields before React attached its handlers. Hydration
then reset the fields to empty, so a mobile test that had already registered
successfully ended up on the login page with an empty email field. With the fields disabled until hydration
finishes, typing only starts once the form works. Browser tests wait for the
fields to become editable and check their values before submitting. The
trade-off is that these forms need JavaScript.

## Where to read the code

```text
src/app/login/page.tsx          checks the session and displays login
src/components/login-form.tsx sends login data from the browser
src/app/api/auth/login/route.ts calls fastapi and sets the cookie
src/app/register/page.tsx       displays registration
src/components/register-form.tsx handles the registration form
src/app/api/auth/register/route.ts validates and creates the account
src/app/account/page.tsx        requires a valid user
src/components/logout-button.tsx calls logout
src/app/api/auth/logout/route.ts removes the cookie
src/app/api/auth/session/route.ts returns the current user
src/lib/session.ts             reads and verifies the session
src/lib/backend.ts             makes server requests to fastapi
src/lib/api.ts                 makes browser requests through next
src/app/api/backend/           forwards known feature routes
src/lib/return-path.ts         keeps return paths inside this frontend
src/lib/navigation.ts          full page navigation after auth changes
src/lib/use-hydrated.ts        keeps forms disabled until hydration finishes
src/components/auth-prompt.tsx shared guest login prompt
src/app/page.tsx               home page
src/components/home/           home hero, featured rows, cards, and styles
src/lib/home.ts                checks the home response and formats cards
src/components/header.tsx      navigation and mobile menu
src/components/footer.tsx      footer
src/app/discover/              discover page (Nathan)
src/components/discover/       search form, results, and pagination (Nathan)
src/components/item-card.tsx   shared item card used by discover (Nathan)
src/lib/catalog.ts             reads discover search parameters and results (Nathan)
src/app/items/                 detail page (Bishal)
src/app/my-lists/              my lists page (Sivan)
src/components/my-lists-client.tsx  planned and completed lists (Sivan)
src/components/save-button.tsx shared save button (Sivan)
src/lib/saved-items.ts         saved-items api helpers (Sivan)
src/components/reviews/        review panel, list, and form (Yousuf)
src/app/globals.css            shared colors and responsive styles
```

Each form has its own state and submit function. Conditions use ordinary `if`
statements. Props have simple interfaces. Styling uses readable CSS classes and shared shadcn theme variables.
There are no generic form builders, schema libraries, custom error classes,
or token stores to learn first. Code comments are lowercase and short.

## Shared UI components

The components in `src/components/ui/` were installed with the official shadcn CLI:

```bash
npx shadcn@latest init --preset nova --base radix --no-monorepo --no-rtl --yes button input label checkbox card alert accordion sheet
npx shadcn add dialog
```

- `Button`: submit, logout, retry, menu, and account navigation controls.
- `Input` and `Label`: login and registration fields.
- `Checkbox`: terms acceptance.
- `Card`: login, registration, and account panels.
- `Alert`: form errors and success/session messages.
- `Dialog`: the guest login prompt and the "Forgot Password?" message.
- `Sheet`: mobile navigation with focus management and Escape-to-close behavior.
- `Accordion`: installed but not currently used by application code.

For example:

```tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

<Label htmlFor="email">Email Address</Label>
<Input id="email" name="email" type="email" />
<Button type="submit">Log In</Button>
```

Add a component when a feature needs it, using the project's installed shadcn CLI:

```bash
npx shadcn add select
```

`components.json` records the registry configuration. Shared colors live in
`src/app/globals.css`, keeping the green and cream design across components.
The generated UI files contain library types and styling; application forms
keep explicit state and normal conditional statements.

## How authentication works

The browser sends credentials to Next.js. Next.js converts login data into the
form fields expected by FastAPI. The backend verifies passwords and issues the
JWT. Next.js checks that token using `/auth/me`, then stores it in an HttpOnly,
SameSite=Lax cookie whose expiry matches the token.

Browser code cannot read the cookie. Private requests go through Next.js, which
adds the bearer token before calling FastAPI. The backend still checks ownership
and permissions. Requests that change data require this frontend's Origin.
After login and logout, a full page navigation makes the server read the updated
cookie. Protected pages validate it again instead of trusting its presence.

The backend has no refresh, password reset, or token-revocation endpoint. Users
log in again after expiry. Logout removes this browser's cookie; it does not
revoke a copied token before that token expires. Production cookies use Secure
and need HTTPS. This is a minimal learning version, not a complete public
hosting setup with rate limiting and request-size policies.

`BACKEND_API_URL` and `APP_ORIGIN` are server configuration. Do not put JWT signing
secrets or provider keys in public frontend variables.

### Differences from the assignment examples

The assignment examples use Axios and store the token in `localStorage`. This
frontend uses the shared `fetch` helpers (`apiRequest()` in the browser,
`backendRequest()` on the server) and keeps the JWT in an HttpOnly cookie. Browser
JavaScript cannot read that cookie, so injected scripts cannot steal the
token. Routing uses the Next.js App Router, so React Router is not needed.

## Fetching data in future client components

```typescript
import { apiRequest } from "@/lib/api";

const results = await apiRequest("/items?category=books&q=Hobbit");

const savedItem = await apiRequest("/saved-items/", "POST", {
  item_id: 101,
});
```

Search results can have a null local ID. Open `/items/{category}/{external_id}` to
store an item before saving it. Saved-item IDs, review IDs, and local catalog IDs
are different. The saved-items response includes a nested `catalog_item` summary
for rendering the My Lists cards. The shared Save Button resolves a missing local
ID through the catalog Detail endpoint and sends only the internal numeric ID.

## Build and check types

```bash
npm run typecheck
npm run build
npm run start
```

There is no `lint` script for now. Next.js's ESLint setup depends on
`typescript-eslint`, which currently supports TypeScript only up to version 6.0,
and this project uses TypeScript 7. The team decided to keep TypeScript 7 and
not use ESLint until `typescript-eslint` supports it. Type checking, unit tests,
the production build, and the browser tests are run instead. Do not report lint
results.

`next dev` writes an `AGENTS.md` file in this folder with instructions for AI coding tools.
Setting `agentRules: false` in `next.config.ts` turns this off.

## Frontend tests

Run from `frontend/`:

```bash
npm test
npm run test:coverage
npx playwright install chromium
npm run test:integration
```

All checks pass, and coverage meets the 50 percent thresholds. The exact numbers
from the latest run are kept in one place:
[UNIT_TESTS.md](UNIT_TESTS.md#latest-results) for unit tests and coverage, and
[INTEGRATION_TESTS.md](INTEGRATION_TESTS.md#what-is-checked) for browser tests.

Vitest uses mocked requests for unit/component tests. Playwright starts Next.js
and the real FastAPI application on isolated test ports with a temporary database
and generated test credentials. Login, registration, Home, saving from Home, and
My Lists are exercised in the browser. The combined workflow test still saves,
completes, and reviews an item through the Next.js API proxy instead of clicking
through the pages (see [Known gaps](#known-gaps)).

See [unit tests and coverage](UNIT_TESTS.md), [integration setup](INTEGRATION_TESTS.md),
and [team test ownership](tests/README.md) for requirements, evidence, and commands.
Generated coverage, Playwright reports, traces, and screenshots are ignored by Git.
