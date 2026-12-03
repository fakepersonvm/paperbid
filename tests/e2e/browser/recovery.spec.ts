// A damaged current workspace must never lock the user out. Import validation stops known bad shapes
// (packages/engine/src/core/portable.ts); this covers anything that still gets through: the root
// error boundary (apps/web/src/app/error.tsx) offers another workspace or removing the broken one.
// The damaged state is written straight to IndexedDB, as an older version or a bug could leave it.
import { test, expect } from "./fixtures.ts";
import { onboard, readState } from "./helpers.ts";

test("a workspace that crashes every page can be switched away from or removed", async ({ page }) => {
  await onboard(page, "Northloop");
  const good = await readState<{ id: string; name: string }>(page);

  await page.evaluate(
    (state) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("keyval-store");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("keyval", "readwrite");
          const store = tx.objectStore("keyval");
          // notifications: [null] made the top bar throw on every page before import validation.
          store.put({ ...state, id: "ws_broken", name: "Broken copy", notifications: [null] }, "paperbid:ws:ws_broken");
          store.put("ws_broken", "paperbid:current");
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    good,
  );

  await page.goto("/home");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await expect(page.getByText("Broken copy")).toBeVisible();
  // Still broken after a reload (the damaged workspace is the current one) ...
  await page.reload();
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  // ... and the other workspace is one click away.
  await expect(page.getByRole("button", { name: good.name })).toBeVisible();

  await page.getByRole("button", { name: "Remove this workspace" }).click();
  await page.waitForURL("**/home");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toHaveCount(0);
  const after = await readState<{ id: string }>(page);
  expect(after.id).not.toBe("ws_broken");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toHaveCount(0);
});
