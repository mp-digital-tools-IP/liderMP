import { defineConfig } from "vite";
export default defineConfig({
  ssr: { noExternal: true, target: "node" },
  build: {
    target: "node24",
    ssr: "server/demo-server.mjs",
    outDir: "dist/demo",
    copyPublicDir: false,
    rollupOptions: {
      output: { entryFileNames: "demo.mjs", inlineDynamicImports: true },
    },
  },
});
