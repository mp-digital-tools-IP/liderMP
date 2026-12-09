import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

// This evidence utility deliberately accepts only a local demo with synthetic identities.
const origin = new URL(process.argv[2] || "http://127.0.0.1:4183");
if (origin.hostname !== "127.0.0.1") throw Error("A local demo is required");
const health = await fetch(new URL("/api/health", origin)).then((r) =>
  r.json(),
);
if (health.mode !== "demo") throw Error("A demo database is required");
const out = resolve(process.argv[3] || "qa/evidence/after");
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [file, role, width, height] of [
    ["01-login", null, 1440, 960],
    ["02-student", "Студент", 1440, 960],
    ["03-mentor", "Наставник", 1440, 960],
    ["04-operator", "Оператор", 1440, 960],
    ["05-admin", "Администратор", 1440, 960],
    ["06-mobile", "Студент", 390, 844],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      locale: "ru-RU",
    });
    await page.goto(origin.href);
    await page.getByRole("button", { name: /^Студент/ }).waitFor();
    if (role) {
      await page.getByRole("button", { name: new RegExp("^" + role) }).click();
      await page.getByRole("navigation", { name: "Разделы Клуба" }).waitFor();
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images]
          .filter((i) => i.loading !== "lazy")
          .map((i) => i.decode()),
      );
    });
    await page.screenshot({
      path: resolve(out, file + ".jpg"),
      quality: 84,
      animations: "disabled",
    });
    await page.close();
  }
} finally {
  await browser.close();
}
