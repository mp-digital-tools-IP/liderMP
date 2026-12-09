import { dirname, resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.mjs";
import { openStore } from "./store.mjs";

// This entry point serves only synthetic examples and always binds to loopback.
const dir = dirname(fileURLToPath(import.meta.url));
const builtClient = resolve(dir, "../client");
const root = existsSync(resolve(builtClient, "index.html"))
  ? builtClient
  : resolve("dist/client");
if (!existsSync(resolve(root, "index.html")))
  throw Error("Сначала соберите клиент: pnpm build");
const port = Number(process.env.CLUB_DEMO_PORT || 4188);
const db = openStore(
  process.argv.includes("--memory")
    ? ":memory:"
    : resolve("data/demo-release-03.sqlite"),
);
const origin = "http://127.0.0.1:" + port;
const { server } = createApp({
  db,
  mode: "demo",
  managedDemo: true,
  host: "127.0.0.1",
  origin,
  staticRoot: root,
});
server.on("error", (e) => {
  console.error(
    e.code === "EADDRINUSE"
      ? "Порт занят. Закройте другую демонстрацию или задайте CLUB_DEMO_PORT."
      : e.message,
  );
  db.close();
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () =>
  console.log("Клуб лидеров · демонстрационные данные · " + origin),
);
