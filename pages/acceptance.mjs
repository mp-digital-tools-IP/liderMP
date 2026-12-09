import { preview } from "vite";

// CI must test only the freshly built, loopback-only sandbox.
const server = await preview({
  configFile: "vite.pages.config.mjs",
  mode: "pages",
  preview: { host: "127.0.0.1", port: 4196, strictPort: true },
});
try {
  await import("./check.mjs");
} finally {
  server.httpServer.close();
  server.httpServer.closeAllConnections();
}
