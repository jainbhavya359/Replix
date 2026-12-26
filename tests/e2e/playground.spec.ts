import { test, expect, type Page } from "@playwright/test";
function click(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true }).click();
}
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#state")).toHaveText("Open");
});
test("explicit seed persists across reload and reopen, clear and delete", async ({
  page,
}) => {
  await expect(page.locator("#nc")).toHaveText("0");
  await click(page, "Seed data");
  await expect(page.locator("#nc")).toHaveText("5");
  await page.reload();
  await expect(page.getByText("Asha Rao", { exact: true })).toBeVisible();
  await click(page, "Close");
  await expect(page.locator("#state")).toHaveText("Closed");
  await expect(page.locator("#seed")).toBeDisabled();
  await click(page, "Open");
  await expect(page.locator("#np")).toHaveText("3");
  await click(page, "Seed data");
  await expect(page.getByRole("alert")).toContainText("DUPLICATE");
  page.on("dialog", (d) => d.accept());
  await click(page, "Clear records");
  await expect(page.locator("#np")).toHaveText("0");
  await click(page, "Seed data");
  await click(page, "Delete database");
  await expect(page.locator("#state")).toHaveText("Closed");
  await click(page, "Open");
  await expect(page.locator("#nc")).toHaveText("0");
});
test("disconnected CRUD after load, including search and product edit", async ({
  page,
  context,
}) => {
  await context.setOffline(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await click(page, "New record");
  await page.getByLabel("Name", { exact: true }).fill("Offline customer");
  await page.getByLabel("City", { exact: true }).fill("Pune");
  await click(page, "Save record");
  await click(page, "Offline customer");
  await click(page, "Edit");
  await page.locator("#name").fill("Changed name");
  await click(page, "Save record");
  await page.getByRole("searchbox").fill("Kolkata");
  await expect(page.getByText("No matches")).toBeVisible();
  await page.getByRole("searchbox").fill("Pune");
  await click(page, "Changed name");
  await expect(page.locator("#json")).toContainText("Pune");
  page.on("dialog", (d) => d.accept());
  await click(page, "Delete record");
  await expect(page.locator("#nc")).toHaveText("0");
  await page.locator("#products").click();
  await click(page, "New record");
  await page.locator("#name").fill("Paper");
  await page.locator("#price").fill("499");
  await click(page, "Save record");
  await click(page, "Paper");
  await click(page, "Edit");
  await page.locator("#stock").fill("8");
  await click(page, "Save record");
  await expect(
    page.getByRole("cell", { name: "8", exact: true }),
  ).toBeVisible();
});
test("native rollback for both failure paths survives reload", async ({
  page,
}) => {
  await click(page, "Transaction lab");
  await click(page, "Commit group");
  await expect(page.locator("#verdict")).toContainText("Committed");
  for (const [button, code] of [
    ["Duplicate ID", "DUPLICATE"],
    ["Invalid stock", "VALIDATION"],
  ] as const) {
    await click(page, button);
    await expect(page.getByRole("alert")).toContainText(code);
    await expect(page.locator("#verdict")).toContainText("Rolled back");
    expect(await page.locator("#before").textContent()).toEqual(
      await page.locator("#after").textContent(),
    );
  }
  await click(page, "Operation log");
  await expect(page.locator("#events")).toContainText("provisional");
  await page.reload();
  await expect(page.locator("#nc")).toHaveText("1");
  await expect(page.locator("#np")).toHaveText("1");
  await expect(page.locator("#pending")).toHaveText("1");
});
test("mobile query paths and invalid filters", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await click(page, "Seed data");
  await expect(page.locator("#nc")).toHaveText("5");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await click(page, "Query lab");
  await click(page, "Run query");
  await expect(page.locator("#metrics")).toContainText("2 matches · index");
  await click(page, "VIP");
  await click(page, "Run query");
  await expect(page.locator("#metrics")).toContainText("2 matches · scan");
  await click(page, "City + VIP");
  await click(page, "Run query");
  await expect(page.locator("#metrics")).toContainText("1 match · index");
  await page.locator("#filter").fill('{"city":2}');
  await click(page, "Run query");
  await expect(page.getByRole("alert")).toContainText("VALIDATION");
});
test("native city cursor and cooperative deletion across tabs", async ({
  page,
  context,
}) => {
  await click(page, "Seed data");
  await expect(page.locator("#nc")).toHaveText("5");
  const keys = await page.evaluate(
    () =>
      new Promise<IDBValidKey[]>((resolve, reject) => {
        const req = indexedDB.open("replix:business-demo");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const handle = req.result;
          const tx = handle.transaction("records_customers", "readonly");
          const cursor = tx
            .objectStore("records_customers")
            .index("city")
            .openCursor("Delhi");
          const ids: IDBValidKey[] = [];
          cursor.onsuccess = () => {
            const entry = cursor.result;
            if (entry) {
              ids.push(entry.primaryKey);
              entry.continue();
            }
          };
          tx.onabort = () => {
            handle.close();
            reject(tx.error);
          };
          tx.oncomplete = () => {
            handle.close();
            resolve(ids);
          };
        };
      }),
  );
  expect(keys).toEqual(["c-101", "c-103"]);
  const peer = await context.newPage();
  await peer.goto("/");
  await expect(peer.locator("#nc")).toHaveText("5");
  page.once("dialog", (d) => d.accept());
  await click(page, "Delete database");
  await expect(page.locator("#notice")).toHaveText("Delete database completed");
  await peer.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(peer.locator("#state")).toHaveText("Closed");
  await click(peer, "Open");
  await expect(peer.locator("#nc")).toHaveText("0");
});
test("denied storage shows an error and keeps retry available", async ({
  page,
}) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("Denied", "SecurityError");
    };
  });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("STORAGE");
  await expect(page.locator("#toggle")).toBeEnabled();
});
