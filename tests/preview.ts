import { preview } from "vite";

// Own the server in this process so Windows teardown needs no child process tree kill.
export default async function startPreview() {
  const server = await preview({
    root: "apps/playground",
    preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  });
  return () => server.close();
}
