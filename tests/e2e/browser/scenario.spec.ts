// Guided scenario: library -> brief -> Start -> fast-forward -> Submit -> grade report.
import { test, expect } from "./fixtures.ts";
import { fastForward, shot, watchErrors } from "./helpers.ts";

test("scenario: start, fast-forward, submit, see the grade", async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto("/learn");
  await expect(page.getByRole("link", { name: /Scale the budget without breaking learning/ })).toBeVisible();
  await shot(page, "30-learn-library");

  await page.getByRole("link", { name: /Scale the budget without breaking learning/ }).click();
  await expect(page).toHaveURL(/\/learn\/meta-scaling-without-reset/);
  await expect(page.getByText("HOW YOU'RE GRADED", { exact: false }).first()).toBeVisible();
  await shot(page, "31-learn-brief");

  await page.getByRole("button", { name: "Start scenario" }).click();
  // The scenario world builds (setup commands + 21 days of history), then opens Ads Manager.
  await expect(page).toHaveURL(/\/meta\//, { timeout: 60_000 });
  const hud = page.getByRole("button", { name: "Submit", exact: true });
  await expect(hud).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Day 1 of 14", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Workspace: Scenario/ })).toBeVisible();
  await shot(page, "32-scenario-hud", false);

  await fastForward(page, "week");
  await expect(page.getByText("Day 8 of 14", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByText("Submit for grading?")).toBeVisible();
  await page.getByRole("button", { name: "Submit now" }).click();

  await expect(page).toHaveURL(/\/learn\/meta-scaling-without-reset\/report/, { timeout: 30_000 });
  await expect(page.getByText(/Grade [A-F]/)).toBeVisible();
  await expect(page.getByText("Debrief").first()).toBeVisible();
  // Doing nothing never reaches $400/day, so this run can't pass.
  await expect(page.getByText(/Not passed \(pass at 70\)/)).toBeVisible();
  await shot(page, "33-scenario-report");
  errs.assertNone();
});
