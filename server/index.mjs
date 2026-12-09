import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "./store.mjs";
import { createApp } from "./app.mjs";
import { assertLiveDatabase } from "./bitrix.mjs";
import { checkPortalConnection } from "./bitrix-admin.mjs";
export { createApp };
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const host = process.env.HOST || "127.0.0.1";
  const mode = process.env.APP_MODE || "demo";
  let bindings = {};
  if (process.env.ROLE_BINDINGS_FILE)
    bindings = JSON.parse(readFileSync(process.env.ROLE_BINDINGS_FILE, "utf8"));
  const db = openStore(
    process.env.DATABASE_PATH || resolve("data/club.sqlite"),
  );
  if (mode === "production") assertLiveDatabase(db);
  const { server } = createApp({
    db,
    host,
    mode,
    origin: process.env.APP_ORIGIN || "http://127.0.0.1:4173",
    issuer: process.env.SSO_ISSUER,
    audience: process.env.SSO_AUDIENCE,
    jwks: process.env.SSO_JWKS_URL,
    roleBindings: bindings,
    inspectCrm: () => checkPortalConnection(process.env),
  });
  server.listen(Number(process.env.PORT) || 4174, host, () =>
    console.log(
      `Club API (${mode}): http://${host}:${Number(process.env.PORT) || 4174}`,
    ),
  );
}
