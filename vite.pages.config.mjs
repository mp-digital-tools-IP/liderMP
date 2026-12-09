import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const outDir = resolve("dist/pages");
export default defineConfig({
  base: "/liderMP/",
  envDir: false,
  publicDir: false,
  plugins: [
    react(),
    {
      name: "standalone-club-demo",
      transformIndexHtml(html) {
        return html
          .replace(
            "<head>",
            '<head>\n    <meta name="robots" content="noindex,nofollow" />',
          )
          .replace(
            "Локальный пилот.",
            "Учебная демонстрация с вымышленными данными.",
          );
      },
      writeBundle() {
        mkdirSync(resolve(outDir, "club-assets"), { recursive: true });
        for (const name of [
          "moscow-polytech.png",
          "club-portal.webp",
          "credits.css",
          "credits.html",
        ]) {
          copyFileSync(
            resolve("public/club-assets", name),
            resolve(outDir, "club-assets", name),
          );
        }
        writeFileSync(resolve(outDir, ".nojekyll"), "");
        const notices = [
          "docs/third-party-notices.txt",
          "node_modules/sql.js/LICENSE",
        ].map((file) => readFileSync(resolve(file), "utf8"));
        writeFileSync(
          resolve(outDir, "third-party-notices.txt"),
          notices.join("\n\nsql.js\n\n"),
        );
      },
    },
  ],
  resolve: {
    alias: [
      { find: /^\.\/session\.js$/, replacement: resolve("pages/session.js") },
      {
        find: /^\.\/platform\.mjs$/,
        replacement: resolve("pages/platform.mjs"),
      },
    ],
  },
  build: {
    outDir,
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          sqlite: ["sql.js"],
          react: ["react", "react-dom/client"],
        },
      },
    },
  },
  preview: { host: "127.0.0.1", port: 4196, strictPort: true },
});
