import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from "jose";
import { createApp } from "../server/app.mjs";
import { openStore, seed } from "../server/store.mjs";

test("собранный ES-модуль в React 17 получает токен оболочки, открывает помощь и возвращает истёкшую сессию", async (t) => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  const claims = { issuer: "https://identity.test", audience: "club-test" };
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(claims.issuer)
    .setAudience(claims.audience)
    .setSubject("test-host")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
  const db = openStore();
  seed(db);
  t.after(() => db.close());
  const app = createApp({
    db,
    mode: "production",
    origin: "https://lk.test",
    ...claims,
    jwks: "https://identity.test/jwks",
    roleBindings: {
      "test-host": { personId: "student-1", role: "student", scope: [] },
    },
    keyResolver: createLocalJWKSet({ keys: [jwk] }),
    staticRoot: resolve("dist/compat17"),
  });
  let expired = false;
  const gateway = createServer((req, res) => {
    if (req.url === "/qa-session") {
      res.setHeader("Cache-Control", "no-store");
      return res.end(expired ? "" : token);
    }
    if (req.url.startsWith("/api/club/"))
      req.url = req.url.replace("/api/club/", "/api/");
    app.server.emit("request", req, res);
  });
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  t.after(
    () =>
      new Promise((r) => {
        gateway.close(r);
        gateway.closeAllConnections();
      }),
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + gateway.address().port);
  await page
    .getByRole("heading", { name: "Проверочная оболочка React 17.0.2" })
    .waitFor();
  await page.getByRole("button", { name: "Помощь", exact: true }).click();
  await page.getByRole("heading", { name: "Помощь по Клубу" }).waitFor();
  expired = true;
  await page.getByRole("button", { name: /Обновить данные/ }).click();
  await page.getByText("Проверочная сессия завершена").waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Помощь", exact: true }).count(),
    0,
  );
  assert.deepEqual(errors, []);
});
