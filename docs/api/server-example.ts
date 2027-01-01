import { randomUUID } from "node:crypto";
import { createHandler } from "@replix/server";
import type { Backend, Principal } from "@replix/server";
import type { Commit, PageRequest } from "@replix/protocol";

// Wire this to an application's verified sessions. The demonstration below
// creates a fresh opaque credential and never logs it or sends it off-device.
export function shop(
  backend: Backend,
  authenticate: (token: string) => Promise<Principal | null>,
) {
  return createHandler({
    backend,
    authenticate,
    schema: {
      customers: { fields: { name: "nonempty" } },
      products: { fields: { stock: "uint" } },
    },
    // Example host rule. Stay pure because MongoDB can retry the transaction.
    accept: (_who, write) =>
      write.collection !== "products" ||
      write.value === null ||
      Number(write.value.stock) <= 1000,
  });
}

export async function demoReceipt(backend: Backend) {
  const token = randomUUID();
  const tenant = randomUUID();
  const handle = shop(backend, async (bearer) =>
    bearer === token
      ? { tenant, subject: "demo", grants: { customers: ["read", "insert"] } }
      : null,
  );
  async function send(path: string, input: Commit | PageRequest) {
    const response = await handle(
      new Request("https://demo.invalid/v1/" + path, {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        },
        body: JSON.stringify(input),
      }),
    );
    if (!response.ok) throw Error("Unexpected status " + response.status);
    return response.json();
  }
  const group: Commit = {
    protocol: 1,
    groupId: "create-customer",
    dependsOn: [],
    mutations: [
      {
        id: "add-1",
        collection: "customers",
        operation: "insert",
        documentId: "c-101",
        baseVersion: null,
        value: { id: "c-101", name: "Asha" },
      },
    ],
  };
  const first = await send("commit", group);
  // Imagine the network lost the first response. Resend exactly the same intent.
  const retry = await send("commit", group);
  const page = await send("changes", { protocol: 1, after: null, limit: 10 });
  return { first, retry, count: page.groups.length };
}
