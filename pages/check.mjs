import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { readSheet } from "read-excel-file/node";

const localDemo = "http://127.0.0.1:4196/liderMP/";
const target = new URL(
  process.argv.slice(2).find((arg) => arg !== "--") || localDemo,
);
const work = resolve("qa/ci/pages");
await mkdir(work, { recursive: true });

const button = (scope, name) =>
  scope.getByRole("button", { name, exact: typeof name === "string" });
const tabs = (page) => page.getByRole("navigation", { name: "Разделы Клуба" });
const tab = (page, name) => button(tabs(page), name).click();
const dialog = (page) => page.getByRole("dialog");
const student = "Александра Демонстрационная";
const requestText = "Помогите выбрать стажировку по инженерному анализу данных";
const requestRow = (page, title) =>
  page.locator("button.application-row").filter({ hasText: title });
const careerRow = (page) => requestRow(page, "Карьерная консультация");
const issues = [];
const apiCalls = [];
const images = new Set();

async function checkImages(page) {
  const found = await page.locator("img").evaluateAll(async (nodes) => {
    await Promise.all(nodes.map((img) => img.decode()));
    return nodes.map((img) => ({
      src: img.currentSrc,
      width: img.naturalWidth,
      height: img.naturalHeight,
    }));
  });
  assert.ok(found.length, "На экране отсутствует символика университета");
  for (const img of found) {
    assert.ok(img.width > 0 && img.height > 0, img.src);
    images.add(img.src);
  }
}

async function start(page) {
  const response = await page.goto(target.href, {
    waitUntil: "domcontentloaded",
  });
  assert.equal(response.status(), 200, "Стартовая страница");
  await page
    .getByRole("heading", { name: "Тестовый вход", exact: true })
    .waitFor();
  await checkImages(page);
}

async function login(page, role) {
  await button(page, new RegExp("^" + role)).click();
  await tabs(page).waitFor();
  await checkImages(page);
}

async function logout(page) {
  await button(page, "Выйти").click();
  await button(page, /^Студент/).waitFor();
}

async function help(page, practice = false) {
  await tab(page, "Помощь");
  await page.getByRole("heading", { name: "Помощь по Клубу" }).waitFor();
  const guides = page.getByRole("region", { name: "Инструкции" });
  await guides.locator(":scope > details > summary").first().waitFor();
  if (!practice) {
    const first = guides.locator(":scope > details").first();
    await first.locator(":scope > summary").click();
    await first.locator("li").first().waitFor();
    return;
  }
  const guide = guides.locator(":scope > details").filter({
    has: page.getByText("Карьерная консультация", { exact: true }),
  });
  await guide.locator(":scope > summary").click();
  await guide.getByText("Потренироваться на примере", { exact: true }).click();
  const answer = async (choice, feedback) => {
    await guide.getByRole("radio", { name: choice, exact: true }).check();
    await button(guide, "Проверить ответ").click();
    await guide.getByText(feedback).waitFor();
  };
  await answer("В указанную мною дату", /^Попробуйте ещё раз/);
  await answer("После согласования времени с Центром карьеры", /^Верно\./);
  await button(guide, "Следующая ситуация").click();
  await answer(
    "Передать оператору запрос переноса в текущей заявке",
    /^Верно\./,
  );
  await button(guide, "Пройти ещё раз").click();
  assert.equal(await guide.getByRole("radio", { checked: true }).count(), 0);
}

async function join(page) {
  await tab(page, "Обзор");
  await button(page, "Вступить в Клуб").click();
  await dialog(page).getByRole("checkbox").check();
  await button(dialog(page), "Подтвердить вступление").click();
  await dialog(page).waitFor({ state: "hidden" });
}

async function details(page, category, title) {
  await tab(page, "Возможности");
  await page.getByLabel("Направление", { exact: true }).selectOption(category);
  const card = page.locator("article").filter({ hasText: title });
  await button(card, "Подробнее").click();
  await dialog(page)
    .getByRole("heading", { name: title, exact: true })
    .waitFor();
}

async function submitRequest(page) {
  await join(page);
  await details(page, "career", "Карьерная консультация");
  await dialog(page).getByLabel("Комментарий оператору").fill(requestText);
  await button(dialog(page), /Подать заявку/).click();
  await careerRow(page).getByText("На рассмотрении", { exact: true }).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await careerRow(page).getByText("На рассмотрении", { exact: true }).waitFor();
  await tab(page, "Баллы");
  await page
    .getByRole("img", {
      name: /Доступно 5000, резерв 5000, использовано 0, лимит 10000/,
    })
    .waitFor();
}

async function accept(page, title, submittedText) {
  const row = requestRow(page, title).filter({ hasText: student });
  await row.click();
  await dialog(page).getByText(submittedText, { exact: true }).waitFor();
  await dialog(page).locator("select[name=status]").selectOption("ACCEPTED");
  await button(dialog(page), "Сохранить действие").click();
  await row.getByText("Принята", { exact: true }).waitFor();
}

async function approveRequest(page) {
  await login(page, "Оператор");
  await help(page);
  await tab(page, "Очередь заявок");
  await accept(page, "Карьерная консультация", requestText);
  await logout(page);
  await login(page, "Студент");
  await tab(page, "Мои заявки");
  await careerRow(page).getByText("Принята", { exact: true }).waitFor();
  assert.equal(await careerRow(page).count(), 1);
}

async function finishMeeting(page) {
  await login(page, "Наставник");
  await help(page);
  await tab(page, "Встречи");
  const row = page
    .locator(".application-row")
    .filter({ hasText: "Обсуждение плана на семестр" });
  const outcome = "Выбрали учебный проект по анализу данных";
  await button(row, "Проведена").click();
  await dialog(page).locator("[name=outcome]").fill(outcome);
  await dialog(page)
    .locator("[name=nextStep]")
    .fill("Согласовать задачу с руководителем проекта");
  await button(dialog(page), "Подтвердить проведение").click();
  await row.getByText(outcome, { exact: true }).waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await row.getByText(outcome, { exact: true }).waitFor();
  assert.equal(await button(row, "Проведена").count(), 0);
}

async function reports(page) {
  await login(page, "Администратор");
  await help(page);
  await tab(page, "Контроль");
  await button(page, "Сверить баллы").click();
  await page.getByText(/Проверено: [1-9]\d*\. Расхождений: 0/).waitFor();
  await tab(page, "Отчёты");
  await page.locator("select[name=category]").selectOption("career");
  let reservationId;
  for (const format of ["xlsx", "csv"]) {
    await page.locator("select[name=format]").selectOption(format);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button(page, "Сформировать отчёт").click(),
    ]);
    assert.equal(download.suggestedFilename(), "club-report." + format);
    const file = await readFile(await download.path());
    if (format === "xlsx") {
      const rows = await readSheet(file);
      const matches = rows.filter(
        (row) => row[2] === "student-1" && row[7] === "RESERVE",
      );
      assert.equal(matches.length, 1);
      const [row] = matches;
      assert.equal(row[3], student);
      assert.equal(row[6], "career");
      assert.deepEqual(row.slice(8, 14), [-5000, 5000, 0, 5000, 5000, 0]);
      assert.equal(row[18], "ACCEPTED");
      reservationId = row[1];
      assert.ok(reservationId);
    } else {
      const csv = file.toString("utf8");
      assert.ok(csv.includes('"ID операции";"personId"'));
      const records = csv
        .split(/\r?\n/)
        .filter((line) => line.includes(reservationId));
      assert.equal(records.length, 1);
      assert.ok(records[0].includes('"career";"RESERVE";"-5000";"5000"'));
      assert.ok(records[0].includes('"ACCEPTED"'));
    }
    console.log(
      format.toUpperCase(),
      file.length,
      "байт, карьерный резерв подтверждён",
    );
  }
}

async function checkMobile(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await login(page, "Студент");
  await button(page, "Вступить в Клуб").waitFor();
  for (const name of [
    "Обзор",
    "Возможности",
    "Мои заявки",
    "Наставник",
    "Баллы",
    "Помощь",
  ]) {
    await tab(page, name);
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      name,
    );
  }
  await help(page, true);
  await tab(page, "Мои заявки");
  assert.equal(await careerRow(page).count(), 0);
  await tab(page, "Обзор");
  await button(page, "Отказаться").click();
  await button(dialog(page), "Подтвердить отказ").click();
  await dialog(page).waitFor({ state: "hidden" });
  await page.getByText("Отказ", { exact: true }).waitFor();
}

async function reset(page) {
  await logout(page);
  const restart = button(page, "Начать демонстрацию заново");
  page.once("dialog", (message) => message.accept());
  await Promise.all([page.waitForEvent("domcontentloaded"), restart.click()]);
  await button(page, /^Студент/).waitFor();
  assert.equal(await restart.count(), 0);
  await login(page, "Студент");
  await button(page, "Вступить в Клуб").waitFor();
  await tab(page, "Мои заявки");
  assert.equal(await careerRow(page).count(), 0);
}

async function checkCatalog(page) {
  const course = "Ораторское мастерство и навыки ведения переговоров";
  const shirt = "Футболка с принтом";
  const message = "Готовлю презентацию инженерного проекта";
  const size = "XL";
  await start(page);
  await login(page, "Студент");
  await join(page);
  for (const [category, title] of [
    ["dpo", course],
    ["merch", shirt],
  ]) {
    await details(page, category, title);
    const form = dialog(page);
    await form.getByText("Баллы и места тестовые.", { exact: true }).waitFor();
    const link = form.getByRole("link", {
      name:
        category === "dpo"
          ? "Программа на сайте Политеха"
          : "Посмотреть в магазине Политеха",
    });
    const source = new URL(await link.getAttribute("href"));
    const submit = button(form, /Подать заявку и зарезервировать/);
    if (category === "dpo") {
      assert.equal(source.origin, "https://mospolytech.ru");
      assert.ok(
        source.pathname.endsWith(
          "/courses/oratorskoe-masterstvo-i-navyki-vedeniya-peregovorov/",
        ),
      );
      await form.getByLabel("Комментарий оператору").fill(message);
    } else {
      assert.equal(source.origin, "https://store.mospolytech.ru");
      assert.match(source.hash, /^#bx_\d+_918_/);
      const answer = form.getByLabel("Желаемый размер");
      await submit.click();
      assert.ok(await answer.evaluate((input) => input.validity.valueMissing));
      await answer.fill("   ");
      await submit.click();
      assert.ok(
        await answer.evaluate((input) => input.validity.patternMismatch),
      );
      await answer.fill(size);
    }
    await submit.click();
    await requestRow(page, title)
      .getByText("На рассмотрении", { exact: true })
      .waitFor();
  }
  await tab(page, "Баллы");
  for (const name of [
    "Доступно 20000, резерв 10000, использовано 0, лимит 30000",
    "Доступно 6000, резерв 4000, использовано 0, лимит 10000",
  ])
    await page.getByRole("img", { name, exact: true }).waitFor();
  await logout(page);
  await login(page, "Оператор");
  await tab(page, "Очередь заявок");
  await accept(page, course, message);
  await accept(page, shirt, size);
  await logout(page);
  await login(page, "Студент");
  await tab(page, "Мои заявки");
  for (const title of [course, shirt]) {
    await requestRow(page, title)
      .getByText("Принята", { exact: true })
      .waitFor();
  }
  assert.equal(await page.locator("button.application-row").count(), 2);
  await logout(page);
  console.log(
    "Программа ДПО и футболка, обязательность размера, резервы и ответы оператора проверены",
  );
}

async function roster(page) {
  await tab(page, "Участники");
  const mentors = page
    .locator("details")
    .filter({ hasText: "Наставники и встречи · 5" });
  await mentors.getByRole("table").waitFor();
  const rows = await mentors
    .locator("tbody tr")
    .evaluateAll((nodes) =>
      nodes.map(({ cells }) => [
        cells[0].innerText,
        cells[2].innerText,
        cells[3].innerText,
      ]),
    );
  const expected = [
    ["Елена Примерова", "3", "3"],
    ["Алексей Пилотный", "1", "1"],
    ["Ольга Чертёжная", "2", "1"],
    ["Денис Проектный", "1", "1"],
    ["Вера Практикова", "2", "1"],
  ];
  assert.deepEqual(rows.sort(), expected.sort());
}

async function template(page) {
  const panel = page.getByRole("region", { name: "Связь с Битрикс24" });
  await panel.getByText(/Учебный режим. Запросы в CRM отключены/).waitFor();
  assert.equal(await button(panel, "Проверить поля Битрикс24").count(), 0);
  await panel.getByText("Настройка после размещения в Политехе").click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button(panel, "Скачать шаблон соответствий").click(),
  ]);
  assert.equal(download.suggestedFilename(), "bitrix-mapping.draft.json");
  const draft = JSON.parse(await readFile(await download.path(), "utf8"));
  assert.equal(draft.member.externalKeyMode, "personId");
  assert.match(draft.member.externalKeyField, /_STUDENT_ID$/);
  for (const type of ["member", "application", "opportunity"]) {
    assert.equal(draft[type].entityTypeId, 0);
    assert.ok(draft[type].fields.title);
  }
  console.log("Загружен учебный шаблон Битрикс24 для трёх процессов");
}

async function demoLifecycle(page) {
  // Only the fresh, opener-less tab on the local, browser-only build can do this.
  assert.equal(target.href, localDemo);
  assert.equal(page.url().split("#")[0], localDemo);
  assert.equal(await page.opener(), null);
  const controls = page.getByRole("region", { name: "Тестовые данные" });
  const ready = controls.getByText(
    /Наставников 5 · Проведено встреч 9 · Возможностей 10/,
  );
  await controls.getByText(/Изменения видны только в этой вкладке/).waitFor();
  await ready.waitFor();
  const remove = button(controls, "Удалить тестовые данные");
  const confirmation = controls.getByRole("group", {
    name: "Подтверждение удаления",
  });
  await remove.click();
  await button(confirmation, "Отмена").click();
  await confirmation.waitFor({ state: "hidden" });
  await ready.waitFor();
  await remove.click();
  await button(confirmation, "Подтвердить удаление").click();
  const empty = controls.getByText(/Учебная база пуста/);
  await empty.waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await empty.waitFor();
  await tab(page, "Участники");
  await page.getByRole("heading", { name: "Участники Клуба" }).waitFor();
  assert.equal(await page.getByText(/Наставники и встречи ·/).count(), 0);
  assert.equal(await button(page, "Управление").count(), 0);
  await logout(page);
  await button(page, /^Студент/).click();
  await page
    .getByRole("alert")
    .filter({ hasText: /Учебные данные удалены.*Войдите администратором/ })
    .waitFor();
  assert.equal(await tabs(page).count(), 0);
  await login(page, "Администратор");
  await tab(page, "Контроль");
  await button(controls, "Восстановить тестовые данные").click();
  await ready.waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await ready.waitFor();
  await roster(page);
  await logout(page);
  await login(page, "Студент");
  await button(page, "Вступить в Клуб").waitFor();
  await tab(page, "Мои заявки");
  assert.equal(await page.locator("button.application-row").count(), 0);
  console.log(
    "Отмена, очистка изолированной вкладки и восстановление проверены после перезагрузок",
  );
}

const browser = await chromium.launch({ downloadsPath: work });
const context = await browser.newContext({
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  serviceWorkers: "block",
  viewport: { width: 1440, height: 960 },
});
context.setDefaultTimeout(25_000);
context.setDefaultNavigationTimeout(65_000);
context.on("page", (page) => {
  page.on("pageerror", (e) => issues.push(e.message));
  page.on("console", (log) => {
    if (log.type() === "error") issues.push(log.text());
  });
});
context.on("requestfailed", (request) =>
  issues.push(request.failure()?.errorText + " " + request.url()),
);
context.on("response", (response) => {
  if (response.status() >= 400)
    issues.push(response.status() + " " + response.url());
});
// This acceptance run must exercise only the offline transport, even on a public preview.
await context.route("**/*", (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (/\/api(?:\/|$)/.test(url.pathname)) {
    apiCalls.push(url.href);
    return route.abort();
  }
  if (url.origin !== target.origin || request.method() !== "GET") {
    issues.push("Запрещённый запрос " + request.method() + " " + url.href);
    return route.abort();
  }
  return route.continue();
});
const page = await context.newPage();
try {
  await start(page);
  await login(page, "Студент");
  await help(page, true);
  await submitRequest(page);
  console.log("Студент, практикум, резерв и перезагрузка прошли");
  const mobile = await context.newPage();
  await checkMobile(mobile);
  await logout(page);
  await approveRequest(page);
  console.log("Оператор принял заявку, статус виден студенту");
  await logout(page);
  await finishMeeting(page);
  console.log("Наставник записал итог прошедшей встречи");
  await logout(page);
  await reports(page);
  const examples = await context.newPage();
  await checkCatalog(examples);
  await login(examples, "Администратор");
  await roster(examples);
  await tab(examples, "Контроль");
  await template(examples);
  if (target.href === localDemo) await demoLifecycle(examples);
  await page.reload({ waitUntil: "domcontentloaded" });
  await tab(page, "Участники");
  await page.getByRole("row").filter({ hasText: student }).waitFor();
  await reset(page);
  await mobile.reload({ waitUntil: "domcontentloaded" });
  await mobile.getByText("Отказ", { exact: true }).waitFor();
  assert.ok(images.size >= 2, "Ожидаются как минимум логотип и иллюстрация");
  assert.deepEqual(apiCalls, []);
  assert.deepEqual(issues, []);
  console.log("Готово", {
    url: target.href,
    images: images.size,
    roles: 4,
    mobile: 390,
    api: 0,
    errors: 0,
    reset: true,
    localLifecycle: target.href === localDemo,
  });
} catch (error) {
  console.error("Диагностика", { apiCalls, issues });
  await Promise.allSettled(
    context.pages().map((p, index) =>
      p.screenshot({
        path: resolve(work, "failure-" + index + ".png"),
        timeout: 5000,
      }),
    ),
  );
  throw error;
} finally {
  await browser.close();
}
