import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function registerAndLogIn(page: Page) {
  const email = "workflow-" + randomUUID() + "@example.com";
  const password = randomUUID() + "-password";

  await page.goto("/register");
  await expect(page.getByLabel("Full Name")).toBeEditable();
  await page.getByLabel("Full Name").fill("Workflow Reader");
  await page.getByLabel("Email Address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm Password").fill(password);
  await page.locator("#terms").check();
  await page.getByRole("button", { name: "Sign Up", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?registered=1/);

  const emailInput = page.getByLabel("Email Address");
  await expect(emailInput).toBeEditable();
  await emailInput.fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log In", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
}

async function postReview(page: Page, rating: string, text: string) {
  await page.getByRole("radio", { name: rating, exact: true }).check();
  await page.getByLabel("Review (optional)").fill(text);
  await page.getByRole("button", { name: "Post review" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: text })).toBeVisible();
  await expect(page.getByText("You have already reviewed this item.")).toBeVisible();
  await expect(page.getByLabel("Review (optional)")).toHaveCount(0);
}

test("review now: save, complete, and review without leaving Detail", async ({
  page,
  context,
}) => {
  const reviewText = "Reviewed right after finishing it " + randomUUID();
  await registerAndLogIn(page);

  await page.goto("/discover?q=Silent&category=books");
  await page.getByRole("link", { name: "The Silent Forest" }).click();
  // detail remembers the search it was opened from
  await expect(page).toHaveURL(
    /\/items\/books\/books-home-1\?from=discover&q=Silent&category=books$/,
  );
  await expect(
    page.getByRole("link", { name: "← Back to Discover" }),
  ).toHaveAttribute("href", "/discover?q=Silent&category=books");

  // signed-in users who have not saved the item get an explanation, not a form
  await expect(
    page.getByText("Save this item and mark it as completed to write a review."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Post review" })).toHaveCount(0);

  await page.getByRole("button", { name: "Save item to My Lists" }).click();
  await expect(page.getByText("Added to your Planned list.")).toBeVisible();
  await expect(
    page.getByText("Mark this item as completed to write a review."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Mark as Completed" }).click();
  await expect(
    page.getByText("Marked as completed. You can now write a review below."),
  ).toBeVisible();

  await postReview(page, "4", reviewText);
  await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();

  // the stored state comes back after a refresh
  await page.reload();
  await expect(page.getByText("This item is in your Completed list.")).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: reviewText }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Post review" })).toHaveCount(0);

  const saved = await context.request.get("/api/backend/saved-items/");
  expect(await saved.json()).toEqual([
    expect.objectContaining({
      status: "completed",
      catalog_item: expect.objectContaining({ external_id: "books-home-1" }),
    }),
  ]);
});

test("review later: save on Detail, complete in My Lists, then jump to the review", async ({
  page,
}) => {
  const reviewText = "Came back later to review this " + randomUUID();
  await registerAndLogIn(page);

  await page.goto("/items/movies/movies-home-2");
  await page.getByRole("button", { name: "Save item to My Lists" }).click();
  await expect(page.getByRole("button", { name: "Mark as Completed" })).toBeVisible();

  // an already-saved item keeps its status after a refresh
  await page.reload();
  await expect(page.getByRole("button", { name: "Mark as Completed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save item to My Lists" })).toHaveCount(0);

  await page.goto("/my-lists");
  await expect(
    page.getByRole("link", { name: "Midnight Express", exact: true }),
  ).toHaveAttribute(
    "href",
    "/items/movies/movies-home-2",
  );
  await page.getByRole("button", { name: "Mark as Completed" }).click();
  await expect(page.getByText("Item moved to Completed.")).toBeVisible();

  await page.getByRole("tab", { name: "Completed (1)" }).click();
  await page.getByRole("link", { name: "Write a review for Midnight Express" }).click();
  await expect(page).toHaveURL(/\/items\/movies\/movies-home-2#reviews$/);
  await expect(page.getByRole("button", { name: "Post review" })).toBeInViewport();

  await postReview(page, "5", reviewText);

  // a direct load lands on the user's existing review and its controls
  await page.goto("/");
  await page.goto("/items/movies/movies-home-2#reviews");
  await expect(
    page.getByRole("listitem").filter({ hasText: reviewText }),
  ).toBeInViewport();
  await expect(page.getByRole("button", { name: "Edit" })).toBeInViewport();

  // the title link opens the same Detail page
  await page.goto("/my-lists");
  await page.getByRole("tab", { name: "Completed (1)" }).click();
  await page.getByRole("link", { name: "Midnight Express", exact: true }).click();
  await expect(page).toHaveURL(/\/items\/movies\/movies-home-2$/);
  await expect(page.getByText("This item is in your Completed list.")).toBeVisible();
});

test("guests see reviews and a login prompt instead of the form", async ({ page }) => {
  await page.goto("/items/books/books-home-2");

  await expect(page.getByRole("heading", { name: "InterestFinder reviews" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Log in", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save item to My Lists" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Post review" })).toHaveCount(0);
});
