import { createServer } from "node:http";
import { resolve } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { build } from "vite";
import { it, expect } from "vitest";
import type { Backend } from "@replix/server";
import type { openShop } from "../../docs/api/sync-example.js";
import { demoSession } from "./sync.js";

declare global {
  interface Window {
    demo: { openShop: typeof openShop };
    shop: Awaited<ReturnType<typeof openShop>>;
    reconnect: Promise<string>;
  }
}

export function browserContract(connect: () => Promise<Backend>) {
  it("sync demo and conflict demo in Chromium handle reconnect, replay and review", async () => {
    const backend = await connect();
    const { tenant, subject, token, handle } = demoSession(backend);
    // Bundle the documented browser entry from public workspace exports.
    const output = await build({
      configFile: false,
      logLevel: "error",
      build: {
        write: false,
        lib: {
          entry: resolve("docs/api/sync-example.ts"),
          formats: ["iife"],
          name: "demo",
        },
      },
    });
    const resultFile = Array.isArray(output) ? output[0] : output;
    if (!resultFile || !("output" in resultFile))
      throw Error("Expected a single build");
    const bundle = resultFile.output[0];
    if (bundle?.type !== "chunk") throw Error("Missing browser example");
    let drop = true;
    const server = createServer(async (req, res) => {
      try {
        if (req.url === "/") {
          res
            .writeHead(200, { "content-type": "text/html" })
            .end('<!doctype html><script src="/example.js"></script>');
          return;
        }
        if (req.url === "/example.js") {
          res
            .writeHead(200, { "content-type": "text/javascript" })
            .end(bundle.code);
          return;
        }
        if (
          req.method !== "POST" ||
          !["/v1/commit", "/v1/changes"].includes(req.url ?? "")
        ) {
          res.writeHead(404).end();
          return;
        }
        const headers = new Headers();
        for (const key of ["authorization", "x-replix-scope", "content-type"]) {
          const value = req.headers[key];
          if (typeof value === "string") headers.set(key, value);
        }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        const response = await handle(
          new Request("http://127.0.0.1" + req.url, {
            method: "POST",
            headers,
            body: Buffer.concat(chunks),
          }),
        );
        if (drop && req.url === "/v1/commit" && response.ok) {
          drop = false;
          res.destroy();
          return;
        }
        res
          .writeHead(response.status, {
            "content-type": "application/json",
            "cache-control": "no-store",
          })
          .end(await response.text());
      } catch {
        res.destroy();
      }
    });
    const browser = await chromium.launch();
    try {
      await new Promise<void>((ok, fail) =>
        server.once("error", fail).listen(0, "127.0.0.1", ok),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw Error("Missing address");
      const origin = "http://127.0.0.1:" + address.port;
      async function visit(page: Page) {
        await page.goto(origin);
        await page.evaluate(
          async ({ tenant, subject, token }) => {
            window.shop = await window.demo.openShop(
              "shop",
              {
                baseUrl: location.origin,
                tenant,
                subject,
                token: () => token,
              },
              "fields",
            );
          },
          { tenant, subject, token },
        );
      }
      async function reconnect(page: Page) {
        await page.evaluate(() => {
          window.reconnect = new Promise<string>((resolve) => {
            const detach = window.shop.client.listenForReconnect(
              window,
              (error) => {
                detach();
                resolve(
                  error instanceof Error && "code" in error
                    ? String(error.code)
                    : "unknown",
                );
              },
              () => {
                detach();
                resolve("ok");
              },
            );
          });
        });
        await page.context().setOffline(false);
        return page.evaluate(() => window.reconnect);
      }
      // Separate contexts have independent IndexedDB stores at the same origin.
      const a = await (await browser.newContext()).newPage();
      const b = await (await browser.newContext()).newPage();
      await visit(a);
      await visit(b);
      await a.context().setOffline(true);
      const attempt = await a.evaluate(async () => {
        await window.shop.customers.insert({ id: "a", name: "Asha" });
        return window.shop.client.sync().catch((error) => error.code);
      });
      expect(attempt).toBe("NETWORK");
      expect(await b.evaluate(() => window.shop.customers.count())).toBe(0);
      expect(await backend.events(tenant, ["customers"], null, 5)).toHaveLength(
        0,
      );
      expect(await reconnect(a)).toBe("NETWORK");
      expect(drop).toBe(false);
      expect(await backend.events(tenant, ["customers"], null, 5)).toHaveLength(
        1,
      );
      await visit(a);
      expect(
        (await a.evaluate(() => window.shop.client.status())).prepared,
      ).toBeTruthy();
      // A second real reconnect after reload retries the saved request.
      await a.context().setOffline(true);
      expect(await reconnect(a)).toBe("ok");
      expect(await backend.events(tenant, ["customers"], null, 5)).toHaveLength(
        1,
      );
      const result = await b.evaluate(() => window.shop.client.sync());
      expect(result).toMatchObject({ sent: 0, received: 1 });
      expect(result.checkpoint).toBeTruthy();
      await visit(b);
      for (const page of [a, b]) {
        expect(
          await page.evaluate(() => window.shop.customers.findAll()),
        ).toEqual([{ id: "a", name: "Asha" }]);
        expect(await page.evaluate(() => window.shop.client.status())).toEqual({
          checkpoint: result.checkpoint,
          pending: [],
          prepared: null,
        });
      }
      console.info(
        "Chromium sync demo • offline write → dropped HTTP reply → reload → reconnect • 1 effect, 2 matching databases",
      );
      // Diverge while disconnected from the other writer, then reload the dispute.
      await b.context().setOffline(true);
      await b.evaluate(() =>
        window.shop.customers.update("a", { name: "Device B" }),
      );
      await a.evaluate(async () => {
        await window.shop.customers.update("a", { name: "Device A" });
        await window.shop.client.sync();
      });
      expect(await reconnect(b)).toBe("REVIEW");
      await visit(b);
      const issue = await b.evaluate(
        async () => (await window.shop.client.conflicts())[0]!,
      );
      expect(issue).toMatchObject({
        base: { name: "Asha" },
        local: { name: "Device B" },
        remote: { name: "Device A" },
        fields: ["name"],
      });
      await b.evaluate(async (id) => {
        await window.shop.client.resolve(id, { fields: { name: "local" } });
        await window.shop.client.sync();
      }, issue.id);
      await a.evaluate(() => window.shop.client.pull());
      for (const page of [a, b]) {
        expect(
          await page.evaluate(() => window.shop.customers.get("a")),
        ).toEqual({ id: "a", name: "Device B" });
        expect(
          await page.evaluate(() => window.shop.client.conflicts()),
        ).toEqual([]);
        expect(await page.evaluate(() => window.shop.db.outbox.list())).toEqual(
          [],
        );
      }
      console.info(
        "Chromium conflict demo • offline candidates survived reload • both devices show the chosen name",
      );
    } finally {
      await browser.close();
      server.closeAllConnections();
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  }, 60000);
}
