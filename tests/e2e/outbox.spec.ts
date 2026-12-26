import { test, expect, type Page } from "@playwright/test";

async function load(page: Page) {
  await page.goto("/");
  await expect(page.locator("#state")).toHaveText("Open");
  await expect(page.locator("#engine")).toContainText("v2");
}

test("offline groups keep IDs, order and dependencies after reload and reopen", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await load(page);
  await context.setOffline(true);
  await page.locator("#seed").click();
  await expect(page.locator("#pending")).toHaveText("1");
  await page.locator("[data-page=outbox]").click();
  await expect(page.locator("#queue")).toContainText("8 mutations");
  await page.locator("#follow").click();
  await expect(page.locator("#pending")).toHaveText("2");
  await expect(page.locator("#queue")).toContainText("depends on Group 1");
  await page.locator("#queue summary").first().click();
  const before = await page.locator("#queue pre").allTextContents();
  expect(before).toHaveLength(2);
  expect(before.join("")).not.toContain("Asha");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await page.locator("#toggle").click();
  await expect(page.locator("#queue details")).toHaveCount(0);
  await page.locator("#toggle").click();
  await expect(page.locator("#pending")).toHaveText("2");
  expect(await page.locator("#queue pre").allTextContents()).toEqual(before);
  await context.setOffline(false);
  await page.reload();
  await expect(page.locator("#np")).toHaveText("4");
  expect(await page.locator("#queue pre").allTextContents()).toEqual(before);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#clear").click();
  await expect(page.locator("#pending")).toHaveText("3");
  await expect(page.locator("#queue summary").last()).toContainText(
    "9 mutations",
  );
  await expect(page.locator("#queue summary").last()).toContainText(
    "depends on Group",
  );
  await expect(page.locator("#nc")).toHaveText("0");
});

test("a rejected native outbox add rolls back a business insert and prior pair", async ({
  page,
}) => {
  await load(page);
  // Force only the second mutation ID to collide. Chromium enforces the real unique index.
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    let id: string | undefined;
    IDBObjectStore.prototype.add = function (value, key) {
      if (this.name === "_outbox") {
        id ??= value.id;
        value = { ...value, id };
      }
      return add.call(this, value, key);
    };
  });
  await page.locator("#seed").click();
  await expect(page.getByRole("alert")).toContainText("OUTBOX");
  await page.reload();
  await expect(page.locator("#nc")).toHaveText("0");
  await expect(page.locator("#np")).toHaveText("0");
  await expect(page.locator("#pending")).toHaveText("0");
  await page.locator("#seed").click();
  await expect(page.locator("#pending")).toHaveText("1");
});

test("migrates an actual populated v1 database without creating history", async ({
  page,
}) => {
  // Fulfil a blank same-origin page before starting the current application.
  await page.route("**/fixture", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Legacy fixture</title>",
    }),
  );
  await page.goto("/fixture");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("replix:business-demo", 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          // This is the sorted signature and physical layout written by Phase 1.
          db.createObjectStore("_replix").add(
            JSON.stringify({
              customers: {
                fields: { city: "nonempty", name: "nonempty", vip: "boolean" },
                indexes: ["city"],
              },
              products: {
                fields: { name: "nonempty", pricePaise: "uint", stock: "uint" },
                indexes: ["stock"],
              },
            }),
            "schema",
          );
          const customers = db.createObjectStore("records_customers", {
            keyPath: "id",
          });
          customers.createIndex("city", "city");
          customers.add({
            id: "original",
            name: "Legacy customer",
            city: "Delhi",
            vip: true,
          });
          db.createObjectStore("records_products", {
            keyPath: "id",
          }).createIndex("stock", "stock");
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
      }),
  );
  await load(page);
  await expect(page.locator("#pending")).toHaveText("0");
  await page.getByRole("button", { name: "Legacy customer" }).click();
  await page.locator("#edit").click();
  await page.locator("#place").fill("Pune");
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(page.locator("#pending")).toHaveText("1");
  await page.reload();
  await expect(page.locator("#rows")).toContainText("Pune");
  await expect(page.locator("#queue pre")).toContainText(
    '"operation": "update"',
  );
  await expect(page.locator("#queue pre")).toContainText(
    '"documentId": "original"',
  );
});
