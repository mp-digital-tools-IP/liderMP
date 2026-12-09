import { dirname, resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.mjs";
import { openStore, command, mutate } from "./store.mjs";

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
    : resolve("data/demo-release-02.sqlite"),
);
const origin = "http://127.0.0.1:" + port;
const { server } = createApp({
  db,
  mode: "demo",
  host: "127.0.0.1",
  origin,
  staticRoot: root,
});
const operator = { id: "operator-1", role: "operator", scope: ["career"] };
command(db, { id: "demo-setup" }, "review-examples-v1", {}, () => {
  // Two independent examples let an operator try acceptance and completion immediately.
  for (const id of ["student-2", "student-8"]) {
    const application = mutate(db, { id, role: "student" }, "apply", {
      opportunity: "career",
      version: 1,
    });
    if (id === "student-8") {
      mutate(db, operator, "transition", {
        id: application.id,
        status: "ACCEPTED",
      });
      db.prepare(
        "UPDATE applications SET status='SCHEDULED',slot=? WHERE id=?",
      ).run(new Date(Date.now() - 86400000).toISOString(), application.id);
    }
  }
  db.prepare("INSERT INTO meetings VALUES(?,?,?,?,?,?)").run(
    "demo-previous-meeting",
    "student-2",
    "mentor-1",
    new Date(Date.now() - 86400000).toISOString(),
    "Обсуждение плана на семестр",
    "SCHEDULED",
  );
  return { ready: true };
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
