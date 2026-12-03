// Settings: export the workspace to JSON, import it back as a new workspace, switch between them.
import { test, expect } from "./fixtures.ts";
import { readFileSync } from "node:fs";
import { onboard, readState, shot, watchErrors } from "./helpers.ts";

test("settings: export and import a workspace", async ({ page }, info) => {
  const errs = watchErrors(page);
  await onboard(page, "Remitrove");
  await page.goto("/settings#data");
  await expect(page.getByRole("button", { name: "Export workspace" })).toBeVisible();
  await shot(page, "40-settings");

  const original = await readState<{ id: string; name: string; brands: Record<string, unknown>; accounts: Record<string, unknown> }>(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export workspace" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^paperbid-.*\.json$/);
  const file = info.outputPath(download.suggestedFilename());
  await download.saveAs(file);
  // Exports are an envelope {paperbid: "workspace", exportedAt, state}.
  const envelope = JSON.parse(readFileSync(file, "utf8")) as { paperbid: string; exportedAt: string; state: typeof original };
  expect(envelope.paperbid).toBe("workspace");
  const exported = envelope.state;
  expect(exported.id).toBe(original.id);
  expect(Object.keys(exported.accounts)).toHaveLength(2);
  await expect(page.getByText("Workspace exported").first()).toBeVisible();

  // Import never overwrites an existing workspace id: it lands as a new current workspace.
  await page.locator("input[type=file]").setInputFiles(file);
  await expect(page.getByText(/^Imported /).first()).toBeVisible();
  const imported = await readState<typeof original>(page);
  expect(imported.id).not.toBe(original.id);
  expect(Object.keys(imported.accounts).sort()).toEqual(Object.keys(original.accounts).sort());
  expect(Object.keys(imported.brands)).toEqual(Object.keys(original.brands));

  // Both workspaces are listed and switchable.
  await page.goto("/settings#workspaces");
  await expect(page.getByText("Remitrove (imported)").first()).toBeVisible();
  await shot(page, "41-settings-after-import", false);
  await page.getByRole("button", { name: "Switch" }).click();
  await expect(page.getByText(/Switched to Remitrove/).first()).toBeVisible();
  expect((await readState<typeof original>(page)).id).toBe(original.id);
  errs.assertNone();
});
