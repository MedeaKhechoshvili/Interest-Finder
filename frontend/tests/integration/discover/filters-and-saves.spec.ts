import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function registerAndLogIn(page: Page, email: string, password: string) {
  await page.goto("/register");
  await expect(page.getByLabel("Full Name")).toBeEditable();
  await page.getByLabel("Full Name").fill("Discover Integration User");
  await page.getByLabel("Email Address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm Password").fill(password);
  await page.locator("#terms").check();
  await page.getByRole("button", { name: "Sign Up", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?registered=1/);

  await expect(page.getByLabel("Email Address")).toBeEditable();
  await page.getByLabel("Email Address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
}

const filteredUrl = "/discover?category=movies&year=1978&genre=Drama";

test("filters, saves from a card, and comes back to the same results", async ({
  page,
}) => {
  await registerAndLogIn(
    page,
    `discover-${randomUUID()}@example.com`,
    `${randomUUID()}-password`,
  );

  // the keyword and the movie filters are applied together with one search
  await page.goto("/discover?category=movies");
  await page.getByLabel("Release year").fill("1978");
  await page.getByLabel("Genre").fill("drama");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/category=movies&year=1978&genre=drama$/);
  await expect(page.getByText("Showing 1–1 of 1 results in movies")).toBeVisible();
  await expect(page.getByRole("link", { name: "Midnight Express" })).toBeVisible();
  await expect(page.getByText("Cure for Wellness")).toHaveCount(0);

  // saving keeps the user on the filtered results
  const bookmark = page.getByRole("button", { name: "Save Midnight Express" });
  await bookmark.click();
  await expect(page.getByText("Added to your Planned list.")).toBeVisible();
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/category=movies&year=1978&genre=drama$/);

  // after a refresh the bookmark still shows the saved state
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Save Midnight Express" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Genre")).toHaveValue("drama");

  // detail and back keep the same filtered search
  await page.getByRole("link", { name: "Midnight Express" }).click();
  await expect(page).toHaveURL(/\/items\/movies\/.+from=discover/);
  await page.getByRole("link", { name: "Back to Discover" }).click();
  await expect(page).toHaveURL(/\/discover\?category=movies&year=1978&genre=drama$/);
  await expect(page.getByLabel("Release year")).toHaveValue("1978");
  await expect(
    page.getByRole("button", { name: "Save Midnight Express" }),
  ).toHaveAttribute("aria-pressed", "true");

  // the item is in My Lists under Planned
  await page.goto("/my-lists");
  await expect(page.getByText("Midnight Express").first()).toBeVisible();
});

test("an empty filtered search can be cleared without losing the category", async ({
  page,
}) => {
  await page.goto(filteredUrl.replace("1978", "1990"));
  await expect(
    page.getByRole("heading", { name: "No results match these filters." }),
  ).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: "Clear filters" })
    .click();
  await expect(page).toHaveURL(/\/discover\?category=movies$/);
  await expect(page.getByText("Showing 1–2 of 2 results in movies")).toBeVisible();
});

test("a guest bookmark asks to log in", async ({ page }) => {
  await page.goto(filteredUrl);
  await page.getByRole("button", { name: "Save Midnight Express" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const login = page.getByRole("dialog").getByRole("link", { name: "Log In" });
  await expect(login).toHaveAttribute(
    "href",
    "/login?next=" + encodeURIComponent(filteredUrl),
  );
});
