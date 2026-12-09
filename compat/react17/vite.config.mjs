import { defineConfig } from "vite";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const fromHost = createRequire(import.meta.url);
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  publicDir: false,
  resolve: {
    alias: [
      { find: /^react$/, replacement: fromHost.resolve("react") },
      { find: /^react-dom$/, replacement: fromHost.resolve("react-dom") },
      {
        find: /^react\/jsx-runtime$/,
        replacement: fromHost.resolve("react/jsx-runtime"),
      },
    ],
  },
  build: {
    outDir: fileURLToPath(new URL("../../dist/compat17", import.meta.url)),
    emptyOutDir: true,
  },
});
