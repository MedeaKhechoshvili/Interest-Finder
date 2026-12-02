import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

// discover reads the test api's eight catalog items through the real proxy

test("discover searches the real api and links results to detail", async function ({
  page,
  request,
}) {
  const responsePromise = page.waitForResponse(function (response) {
    return response.url().includes("/api/backend/items?q=silent");
  });
  await page.goto("/discover?q=silent");
  const response = await responsePromise;
  expect(response.status()).toBe(200);

  // the proxy returns the same results as fastapi itself
  const direct = await request.get(
    "http://127.0.0.1:8001/api/v1/items?q=silent&page=1&page_size=20",
  );
  expect(direct.status()).toBe(200);
  expect((await direct.json()).data).toEqual((await response.json()).data);

  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("status")).toHaveText(
    "Showing 1–1 of 1 results in all categories",
  );
  await expect(
    page.getByRole("link", { name: "The Silent Forest", exact: true }),
  ).toHaveAttribute("href", "/items/books/books-home-1");
  await expect(page.getByLabel("Search")).toHaveValue("silent");

  const fits = await page.evaluate(function () {
    return document.documentElement.scrollWidth <= window.innerWidth;
  });
  expect(fits).toBe(true);
});

test("discover keeps the category and search in the url", async function ({
  page,
}) {
  await page.goto("/discover");
  await expect(page.getByRole("article")).toHaveCount(8);

  await page.getByRole("button", { name: "Movies", exact: true }).click();
  await expect(page).toHaveURL(/\/discover\?category=movies$/);
  await expect(page.getByRole("article")).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Movies", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Release year")).toBeVisible();

  const search = page.getByLabel("Search");
  await expect(search).toBeEditable();
  await search.fill("midnight");
  await expect(search).toHaveValue("midnight");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/discover\?q=midnight&category=movies$/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(
    page.getByRole("link", { name: "Midnight Express", exact: true }),
  ).toBeVisible();

  // the back button returns to the earlier search
  await page.goBack();
  await expect(page).toHaveURL(/\/discover\?category=movies$/);
  await expect(page.getByRole("article")).toHaveCount(2);
  await expect(page.getByLabel("Search")).toHaveValue("");
});

test("discover explains a search with no results", async function ({ page }) {
  await page.goto("/discover?q=nothing-matches-this");
  await expect(
    page.getByRole("heading", {
      name: 'No results found for "nothing-matches-this".',
    }),
  ).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("discover bookmarks prompt guests, then save to my lists after real login", async function ({
  page,
  request,
}) {
  const email = "discover-" + randomUUID() + "@example.com";
  const password = randomUUID() + "-password";
  const registration = await request.post("/api/auth/register", {
    headers: { Origin: "http://localhost:3001" },
    data: {
      full_name: "Discover Reader",
      email: email,
      password: password,
      confirm_password: password,
      terms_accepted: true,
    },
  });
  expect(registration.status()).toBe(201);

  await page.goto("/discover?q=forest");
  const bookmark = page.getByRole("button", {
    name: "Save The Silent Forest",
    exact: true,
  });
  await expect(bookmark).toBeEnabled();
  await bookmark.click();

  // guests log in through the shared prompt and go to home afterward
  const prompt = page.getByRole("dialog", { name: "Join InterestFinder" });
  await expect(prompt).toBeVisible();
  await prompt.getByRole("link", { name: "Log In", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=%2F$/);
  const emailInput = page.getByLabel("Email Address");
  await expect(emailInput).toBeEditable();
  await emailInput.fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await expect(emailInput).toHaveValue(email);
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:3001/");

  // signed in users save through the real detail and saved-items routes
  await page.goto("/discover?q=forest");
  await expect(bookmark).toBeEnabled();
  await expect(bookmark).toHaveAttribute("aria-pressed", "false");
  await bookmark.click();
  await expect(page.getByText("Added to your Planned list.")).toBeVisible();
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await expect(bookmark).toBeDisabled();
  await expect(page).toHaveURL(/\/discover\?q=forest$/);

  await page.goto("/my-lists");
  await expect(page.getByText("The Silent Forest").first()).toBeVisible();

  // a fresh search shows the saved state from the user's list
  await page.goto("/discover?category=books");
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Save Lost In Stone", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
});
