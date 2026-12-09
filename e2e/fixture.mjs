import assert from "node:assert/strict";
import { once } from "node:events";
import { access, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { after, before } from "node:test";
import { chromium } from "playwright";
import { createApp } from "../server/index.mjs";
import { openStore } from "../server/store.mjs";

const port = Number(process.env.CLUB_E2E_PORT || 4183);
const origin = "http://127.0.0.1:" + port;
const roles = {
  student: "Студент",
  mentor: "Наставник",
  operator: "Оператор",
  admin: "Администратор",
};
const evidence = new Map();
let browser;

before(async () => {
  await access(resolve("dist/client/index.html"));
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  if (process.env.CLUB_E2E_EVIDENCE) {
    const dir = resolve(process.env.CLUB_E2E_EVIDENCE);
    await mkdir(dir, { recursive: true });
    await writeFile(
      resolve(dir, "controls.json"),
      JSON.stringify([...evidence.values()], null, 2) + "\n",
    );
  }
});

export async function pilot(t) {
  const db = openStore(":memory:");
  const { server } = createApp({ db, origin, mode: "demo" });
  const listening = once(server, "listening");
  server.listen(port, "127.0.0.1");
  await listening;
  const contexts = [];
  const pages = [];
  const errors = [];
  let useClock = false;
  t.after(async () => {
    await Promise.all(contexts.map((context) => context.close()));
    await new Promise((done) => {
      server.close(done);
      server.closeAllConnections();
    });
    db.close();
    assert.deepEqual(
      errors,
      [],
      "Uncaught frontend errors and server failures",
    );
  });
  async function pageFor(
    identity,
    { viewport = { width: 1440, height: 960 }, embedded = false } = {},
  ) {
    const context = await browser.newContext({
      viewport,
      locale: "ru-RU",
      timezoneId: "Europe/Moscow",
    });
    contexts.push(context);
    const page = await context.newPage();
    pages.push(page);
    if (useClock) await page.clock.setFixedTime(new Date().toISOString());
    page.setDefaultTimeout(4500);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.url().startsWith(origin) && r.status() >= 500)
        errors.push(r.status() + " " + r.url());
    });
    if (process.env.CLUB_E2E_EVIDENCE) {
      await page.exposeFunction("__recordClubControl", (control) => {
        const row = { scenario: t.name, role: identity, ...control };
        evidence.set(JSON.stringify(row), row);
      });
      await page.addInitScript(() => {
        const record = (e) => {
          const element = e
            .composedPath()
            .find((node) =>
              node?.matches?.(
                "button, a[href], input, select, textarea, summary",
              ),
            );
          if (!element) return;
          const label =
            element.getAttribute("aria-label") ||
            element.labels?.[0]?.innerText ||
            element.innerText ||
            element.name ||
            element.type ||
            element.tagName;
          window.__recordClubControl({
            tab: location.hash || location.pathname,
            event: e.type,
            control: label.replace(/\s+/g, " ").trim().slice(0, 130),
          });
        };
        document.addEventListener("click", record, true);
        document.addEventListener("change", record, true);
      });
    }
    await page.goto(origin + (embedded ? "/embed-preview.html" : "/"));
    if (!embedded) {
      await page
        .getByRole("button", { name: new RegExp("^" + roles[identity]) })
        .click();
      await nav(page).waitFor();
    }
    return page;
  }
  // Only test clocks advance. Browser sessions, request validation and SQL writes remain real.
  const baseTime = Date.now();
  function startClock() {
    useClock = true;
    t.mock.timers.enable({ apis: ["Date"], now: baseTime });
  }
  function dateAt(minutes, time = true) {
    const value = new Date(baseTime + minutes * 60_000).toLocaleString(
      "sv-SE",
      { timeZone: "Europe/Moscow" },
    );
    return time ? value.slice(0, 16).replace(" ", "T") : value.slice(0, 10);
  }
  async function advance(minutes) {
    const at = baseTime + minutes * 60_000;
    t.mock.timers.setTime(at);
    await Promise.all(
      pages.map((page) => page.clock.setFixedTime(new Date(at).toISOString())),
    );
  }
  return { db, pageFor, startClock, dateAt, advance };
}
export const nav = (page) =>
  page.getByRole("navigation", { name: "Разделы Клуба" });
export const button = (scope, name) =>
  scope.getByRole("button", { name, exact: typeof name === "string" });
export const dialog = (page) => page.getByRole("dialog");
export async function screen(page, name) {
  if (!process.env.CLUB_E2E_EVIDENCE) return;
  const dir = resolve(process.env.CLUB_E2E_EVIDENCE, "flows");
  await mkdir(dir, { recursive: true });
  await page.screenshot({
    path: resolve(dir, name + ".jpg"),
    quality: 82,
    animations: "disabled",
  });
}
export const tab = async (page, name) => {
  await button(nav(page), name).click();
};
export async function close(page) {
  await button(dialog(page), "Закрыть окно").click();
  await dialog(page).waitFor({ state: "hidden" });
}
export async function join(page) {
  await tab(page, "Обзор");
  await button(page, /^Вступить в Клуб$/i).click();
  await dialog(page).getByRole("checkbox").check();
  await button(dialog(page), "Подтвердить вступление").click();
  await dialog(page).waitFor({ state: "hidden" });
}
export async function snapshot(page) {
  const response = await page.request.get(origin + "/api/snapshot");
  assert.equal(response.status(), 200);
  return response.json();
}
export async function balance(page, category) {
  const data = await snapshot(page);
  return data.people
    .find((p) => p.id === data.user.id)
    .balances.find((b) => b.category === category);
}
export async function categoryCard(page, category) {
  await tab(page, "Возможности");
  await page.getByLabel("Направление", { exact: true }).selectOption(category);
  return page
    .locator("article")
    .filter({ has: button(page, /Подробнее|Изменить/) })
    .first();
}
export async function applyFor(
  page,
  category = "career",
  comment = "Нужна практика по специальности",
) {
  const card = await categoryCard(page, category);
  await button(card, "Подробнее").click();
  await dialog(page).getByLabel("Комментарий оператору").fill(comment);
  await button(dialog(page), /Подать заявку/).click();
  await dialog(page).waitFor({ state: "hidden" });
  await page.waitForURL(/tab=applications/);
}
export async function openRequest(page, owner = false, title) {
  await tab(page, owner ? "Очередь заявок" : "Мои заявки");
  const row = page
    .locator("button.application-row")
    .filter(title ? { hasText: title } : {});
  await row.first().click();
  return dialog(page);
}
export async function transition(page, status, { slot, reason, outcome } = {}) {
  const form = dialog(page);
  await form.locator("select[name=status]").selectOption(status);
  if (slot) await form.locator("[name=slot]").fill(slot);
  if (reason) await form.locator("[name=reason]").fill(reason);
  if (outcome) await form.locator("[name=outcome]").fill(outcome);
  await button(form, "Сохранить действие").click();
  await form.waitFor({ state: "hidden" });
}
export async function refresh(page) {
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/snapshot") && r.ok()),
    button(page, "Обновить данные").click(),
  ]);
}
