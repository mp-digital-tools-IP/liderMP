import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readSheet } from "read-excel-file/node";
import {
  applyFor,
  balance,
  button,
  categoryCard,
  close,
  dialog,
  join,
  nav,
  openRequest,
  pilot,
  refresh,
  screen,
  snapshot,
  tab,
  transition,
} from "./fixture.mjs";
import { getHelpResults } from "../src/clubHelpData.js";
import { getPractice } from "../src/helpPractice.js";
import { command, mutate } from "../server/store.mjs";

test("01 · Вступление, каталог пяти направлений, поиск, отмена и повторная запись", async (t) => {
  const { pageFor } = await pilot(t);
  const student = await pageFor("student");
  assert.equal((await snapshot(student)).people[0].status, "OFFERED");
  assert.equal(await student.locator(".welcome img").count(), 0);
  await button(await categoryCard(student, "career"), "Подробнее").click();
  assert.equal(await button(dialog(student), /Подать заявку/).count(), 0);
  await close(student);
  await tab(student, "Обзор");
  const invitation = button(student, /^Вступить в Клуб$/i);
  await invitation.focus();
  await invitation.press("Enter");
  await dialog(student).getByRole("checkbox").waitFor();
  assert.equal(
    await dialog(student).evaluate((d) => d.contains(document.activeElement)),
    true,
  );
  await button(dialog(student), "Подтвердить вступление").click();
  assert.equal(
    await dialog(student)
      .getByRole("checkbox")
      .evaluate((c) => c.validity.valueMissing),
    true,
  );
  await student.keyboard.press("Escape");
  assert.equal(
    await invitation.evaluate((e) => document.activeElement === e),
    true,
  );
  await join(student);
  const data = await snapshot(student);
  assert.equal(
    data.people[0].balances.reduce((n, b) => n + b.available, 0),
    100000,
  );
  await button(student, "Открыть возможности").click();
  await student.waitForURL(/tab=opportunities/);
  for (const key of Object.keys(data.categories)) {
    const card = await categoryCard(student, key);
    await button(card, "Подробнее").click();
    await dialog(student)
      .getByText(data.categories[key].title, { exact: true })
      .waitFor();
    await close(student);
  }
  const filter = student.getByLabel("Поиск возможности");
  await filter.pressSequentially("никаких-совпадений");
  assert.equal(await filter.inputValue(), "никаких-совпадений");
  await student.getByRole("heading", { name: /Ничего не найдено/ }).waitFor();
  await filter.fill("");
  await applyFor(student);
  assert.equal((await balance(student, "career")).reserved, 5000);
  await tab(student, "Обзор");
  await button(student, "Открыть заявку").click();
  await close(student);
  const req = await openRequest(student);
  await req.locator("summary").click();
  await screen(student, "01-student-submission");
  await req.getByLabel("Причина отмены").fill("Изменилось расписание пары");
  await button(req, "Отменить и вернуть резерв").click();
  await req.waitFor({ state: "hidden" });
  await button(student, "Скрыть сообщение").click();
  assert.equal(await button(student, "Скрыть сообщение").count(), 0);
  const returned = await balance(student, "career");
  assert.deepEqual(
    [returned.available, returned.reserved, returned.spent],
    [10000, 0, 0],
  );
  await tab(student, "Баллы");
  await student.getByRole("cell", { name: "Резерв возвращён" }).waitFor();
  await applyFor(student);
  assert.equal((await snapshot(student)).applications.length, 2);
  await student.getByLabel("Статус заявки").selectOption("CANCELLED");
  assert.equal(await student.locator("button.application-row").count(), 1);
  await student.getByLabel("Поиск заявки").pressSequentially("отсутствует");
  await student
    .getByRole("heading", { name: /Заявки по фильтру не найдены/ })
    .waitFor();
});

test("02 · Отказ от вступления, возврат к приглашению до подтверждения и сохранение отказа", async (t) => {
  const { pageFor } = await pilot(t);
  const page = await pageFor("student");
  const decline = button(page, /^Отказаться/);
  await decline.click();
  await close(page);
  assert.equal((await snapshot(page)).people[0].status, "OFFERED");
  await decline.click();
  await button(dialog(page), "Подтвердить отказ").click();
  await dialog(page).waitFor({ state: "hidden" });
  await page.reload();
  await nav(page).waitFor();
  const data = await snapshot(page);
  assert.equal(data.people[0].status, "DECLINED");
  assert.equal(data.ledger.length, 0);
  assert.equal(await button(page, /^Вступить в Клуб$/i).count(), 0);
});

test("03 · Карьерная консультация от запроса до оказания, комментария и уведомления", async (t) => {
  const { pageFor, startClock, dateAt, advance } = await pilot(t);
  startClock();
  const coordinator = await pageFor("admin");
  await button(await categoryCard(coordinator, "career"), "Изменить").click();
  await dialog(coordinator).locator("[name=perMemberLimit]").fill("1");
  await button(dialog(coordinator), "Сохранить версию").click();
  await dialog(coordinator).waitFor({ state: "hidden" });
  const student = await pageFor("student");
  await join(student);
  await applyFor(student);
  const operator = await pageFor("operator");
  await openRequest(operator, true);
  const request = dialog(operator);
  await request
    .getByText("Нужна практика по специальности", { exact: true })
    .waitFor();
  await button(request, "Добавить комментарий").click();
  await dialog(operator)
    .getByLabel("Кто увидит комментарий")
    .selectOption("STUDENT_VISIBLE");
  await dialog(operator)
    .getByLabel("Текст", { exact: true })
    .fill("Принесите черновик резюме");
  await button(dialog(operator), "Сохранить комментарий").click();
  await dialog(operator).waitFor({ state: "hidden" });
  await openRequest(operator, true);
  await transition(operator, "ACCEPTED");
  await openRequest(operator, true);
  await transition(operator, "SCHEDULED", { slot: dateAt(60) });
  const scheduled = (await snapshot(student)).applications[0];
  assert.equal(
    Date.parse(scheduled.slot),
    Date.parse(dateAt(60) + ":00+03:00"),
  );
  await openRequest(operator, true);
  for (const decision of ["COMPLETED", "NO_SHOW"]) {
    const option = dialog(operator).locator("option[value=" + decision + "]");
    const details = await option.evaluate((el) => ({
      disabled: el.disabled,
      html: el.outerHTML,
      now: new Date().toISOString(),
    }));
    assert.ok(
      details.disabled,
      JSON.stringify({ slot: scheduled.slot, ...details }),
    );
  }
  await close(operator);
  await advance(70);
  await refresh(operator);
  await openRequest(operator, true);
  const status = dialog(operator).locator("select[name=status]");
  await status.selectOption("COMPLETED");
  await dialog(operator)
    .locator("[name=outcome]")
    .fill("Согласован список стажировок и новая версия резюме");
  await dialog(operator)
    .locator("[name=nextStep]")
    .fill("До пятницы отправить резюме на выбранную стажировку");
  await screen(operator, "02-operator-result");
  await button(dialog(operator), "Сохранить действие").click();
  await dialog(operator).waitFor({ state: "hidden" });
  await refresh(student);
  const card = await openRequest(student);
  await card.getByText("Оказано", { exact: true }).waitFor();
  await card.getByText("Принесите черновик резюме", { exact: true }).waitFor();
  await card
    .getByText("Согласован список стажировок и новая версия резюме", {
      exact: true,
    })
    .waitFor();
  await card
    .getByText("До пятницы отправить резюме на выбранную стажировку", {
      exact: false,
    })
    .waitFor();
  await screen(student, "03-student-result");
  assert.equal(await button(card, "Отменить и вернуть резерв").count(), 0);
  await close(student);
  const spent = await balance(student, "career");
  assert.deepEqual(
    [spent.available, spent.reserved, spent.spent],
    [5000, 0, 5000],
  );
  assert.equal(
    (await snapshot(student)).ledger.filter((r) => r.type === "DEBIT").length,
    1,
  );
  await button(student, /Уведомления/).click();
  const unread = button(dialog(student), /Отметить прочитанным/);
  const before = await unread.count();
  assert.ok(before > 0);
  await unread.first().click();
  await dialog(student)
    .locator("button")
    .filter({ hasText: "Отметить прочитанным" })
    .nth(before - 1)
    .waitFor({ state: "hidden" });
  assert.equal(
    (await snapshot(student)).notifications.filter((n) => n.read).length,
    1,
  );
  await close(student);
  await button(await categoryCard(student, "career"), "Подробнее").click();
  await dialog(student)
    .getByText("Вы использовали доступное число записей на эту возможность.", {
      exact: true,
    })
    .waitFor();
  assert.equal(await button(dialog(student), /Подать заявку/).count(), 0);
});

test("04 · Решения оператора, перенос, возврат при отказе и неявке", async (t) => {
  const { pageFor, startClock, dateAt, advance } = await pilot(t);
  startClock();
  const student = await pageFor("student");
  await join(student);
  const operator = await pageFor("operator");
  for (const path of ["reject", "staff-cancel", "no-show"]) {
    await refresh(student);
    await applyFor(student);
    await refresh(operator);
    await operator.getByLabel("Статус заявки").selectOption("SUBMITTED");
    await operator.locator("button.application-row").click();
    if (path === "reject") {
      await transition(operator, "REJECTED", {
        reason: "Слот снят до подтверждения",
      });
    } else {
      await transition(operator, "ACCEPTED");
      await operator.getByLabel("Статус заявки").selectOption("ACCEPTED");
      await operator.locator("button.application-row").click();
      await transition(operator, "SCHEDULED", { slot: dateAt(55) });
      await operator.getByLabel("Статус заявки").selectOption("SCHEDULED");
      await operator.locator("button.application-row").click();
      if (path === "staff-cancel") {
        await transition(operator, "CANCELLED", {
          reason: "Оператор согласовал отмену",
        });
      } else {
        await transition(operator, "SCHEDULED", {
          slot: dateAt(90),
          reason: "Изменилось расписание специалиста",
        });
        assert.equal(
          Date.parse(
            (await snapshot(student)).applications.find(
              (a) => a.status === "SCHEDULED",
            ).slot,
          ),
          Date.parse(dateAt(90) + ":00+03:00"),
        );
        assert.equal((await balance(student, "career")).reserved, 5000);
        await advance(110);
        await refresh(operator);
        await operator.locator("button.application-row").click();
        await transition(operator, "NO_SHOW", {
          reason: "Участник не пришёл к согласованному времени",
        });
      }
    }
    const funds = await balance(student, "career");
    assert.deepEqual(
      [funds.available, funds.reserved, funds.spent],
      [10000, 0, 0],
    );
  }
  const data = await snapshot(student);
  assert.deepEqual(data.applications.map((a) => a.status).sort(), [
    "CANCELLED",
    "NO_SHOW",
    "REJECTED",
  ]);
  assert.equal(data.ledger.filter((r) => r.type === "RELEASE").length, 3);
});

test("05 · Наставник: видимость и версии комментариев, встреча, перенос, завершение и аналитика", async (t) => {
  const { pageFor, startClock, dateAt, advance } = await pilot(t);
  startClock();
  const student = await pageFor("student");
  await join(student);
  const mentor = await pageFor("mentor");
  await tab(mentor, "Мои студенты");
  await mentor.getByLabel("Выбрать студента").selectOption("student-1");
  for (const [visibility, message] of [
    ["STUDENT_VISIBLE", "Обсудить участие в проектной деятельности"],
    ["INTERNAL", "Служебное уточнение координатору"],
  ]) {
    await button(mentor, "Добавить комментарий").click();
    await dialog(mentor)
      .getByLabel("Кто увидит комментарий")
      .selectOption(visibility);
    await dialog(mentor).getByLabel("Текст", { exact: true }).fill(message);
    await button(dialog(mentor), "Сохранить комментарий").click();
    await dialog(mentor).waitFor({ state: "hidden" });
  }
  const internal = mentor
    .locator("article.comment")
    .filter({ hasText: "Служебное уточнение координатору" });
  await button(internal, "Редактировать").click();
  await dialog(mentor)
    .getByLabel("Текст комментария")
    .fill("Обновлённое служебное уточнение");
  await button(dialog(mentor), "Сохранить новую версию").click();
  await dialog(mentor).waitFor({ state: "hidden" });
  await refresh(student);
  await tab(student, "Наставник");
  await student
    .getByText("Обсудить участие в проектной деятельности", { exact: true })
    .waitFor();
  assert.equal(
    await student
      .getByText("Обновлённое служебное уточнение", { exact: true })
      .count(),
    0,
  );
  const learner = await snapshot(student);
  assert.ok(!learner.comments.some((c) => c.visibility === "INTERNAL"));
  await button(
    mentor
      .locator("article.comment")
      .filter({ hasText: "Обновлённое служебное уточнение" }),
    "Удалить",
  ).click();
  await dialog(mentor)
    .getByLabel("Причина удаления")
    .fill("Договорённость уточнена");
  await button(dialog(mentor), "Скрыть комментарий").click();
  await dialog(mentor).waitFor({ state: "hidden" });
  await button(mentor, "Назначить встречу").click();
  await dialog(mentor).locator("select[name=person]").selectOption("student-1");
  await dialog(mentor).getByLabel("Дата и время, МСК").fill(dateAt(40));
  await dialog(mentor)
    .getByLabel("Тема и цель встречи")
    .fill("Первый план на семестр");
  await button(dialog(mentor), "Запланировать").click();
  await dialog(mentor).waitFor({ state: "hidden" });
  await tab(mentor, "Встречи");
  const meeting = mentor
    .locator(".application-row")
    .filter({ hasText: "Первый план на семестр" });
  await button(meeting, "Перенести").click();
  await dialog(mentor).getByLabel("Новое время, МСК").fill(dateAt(80));
  await dialog(mentor)
    .getByLabel("Причина переноса")
    .fill("Совпадение с парой");
  await button(dialog(mentor), "Перенести встречу").click();
  await dialog(mentor).waitFor({ state: "hidden" });
  await refresh(student);
  await student.getByText("Первый план на семестр", { exact: true }).waitFor();
  await advance(95);
  await refresh(mentor);
  await button(meeting, "Проведена").click();
  await dialog(mentor)
    .locator("[name=outcome]")
    .fill("Выбрали один учебный проект");
  await dialog(mentor)
    .locator("[name=nextStep]")
    .fill("Связаться с куратором проекта");
  await screen(mentor, "04-mentor-result");
  await button(dialog(mentor), "Подтвердить проведение").click();
  await dialog(mentor).waitFor({ state: "hidden" });
  assert.equal(
    (await snapshot(mentor)).meetings.find(
      (m) => m.topic === "Первый план на семестр",
    ).status,
    "COMPLETED",
  );
  await refresh(student);
  await student
    .getByText("Выбрали один учебный проект", { exact: true })
    .waitFor();
  await student.getByText(/Связаться с куратором проекта/).waitFor();
  await tab(mentor, "Аналитика");
  const row = mentor
    .getByRole("row")
    .filter({ hasText: "Александра Демонстрационная" });
  assert.deepEqual(await row.getByRole("cell").allInnerTexts(), [
    "Александра Демонстрационная",
    "1",
    "1",
    "Да",
  ]);
});

test("06 · Реестры и приглашения, назначения наставника, приостановка, возврат, завершение участия", async (t) => {
  const { pageFor } = await pilot(t);
  const admin = await pageFor("admin");
  await tab(admin, "Кандидаты");
  const rows = admin
    .getByRole("table", { name: "Реестр студентов" })
    .locator("tbody tr");
  assert.equal(await rows.count(), 6);
  await admin.getByLabel("Статус", { exact: true }).selectOption("DECLINED");
  await admin
    .getByRole("heading", { name: /Нет записей по фильтру/ })
    .waitFor();
  await admin
    .getByLabel("Статус", { exact: true })
    .selectOption("READY_TO_OFFER");
  assert.equal(await rows.count(), 3);
  await admin.getByRole("checkbox", { name: /^Выбрать Дарья/ }).check();
  await admin.getByLabel("Поиск участника").fill("Софья");
  assert.equal(await button(admin, "Открыть вступление").isDisabled(), true);
  await admin.getByLabel("Поиск участника").fill("");
  await admin
    .getByLabel("Факультет", { exact: true })
    .selectOption("Транспорт");
  assert.equal(await rows.count(), 1);
  await admin.getByLabel("Факультет", { exact: true }).selectOption("");
  await admin.getByLabel("Статус", { exact: true }).selectOption("");
  await admin.getByLabel("Выбрать всех по фильтру").check();
  await button(admin, "Открыть вступление").click();
  await button(dialog(admin), "Подтвердить открытие вступления").click();
  const result = dialog(admin);
  await result
    .getByRole("cell", { name: "Приглашён", exact: true })
    .first()
    .waitFor();
  for (const [label, expected] of [
    ["Приглашён", 3],
    ["Ошибка", 2],
    ["Пропущен", 1],
  ]) {
    assert.equal(
      await result.getByRole("cell", { name: label, exact: true }).count(),
      expected,
    );
  }
  await screen(admin, "05-coordinator-invitations");
  await close(admin);
  await tab(admin, "Участники");
  assert.equal(await rows.count(), 2);
  await admin
    .getByLabel("Статус", { exact: true })
    .selectOption("ACTIVE_NO_MENTOR");
  assert.equal(await rows.count(), 0);
  await admin.getByLabel("Статус", { exact: true }).selectOption("");
  const member = rows.filter({ hasText: "Михаил Тестовый" });
  await button(member, "Управление").click();
  await dialog(admin).locator("[name=mentor]").selectOption("mentor-2");
  await button(dialog(admin), "Назначить").click();
  await dialog(admin).waitFor({ state: "hidden" });
  for (const [status, reason] of [
    ["SUSPENDED", "Академическая пауза"],
    ["ACTIVE", "Вернулся к занятиям"],
    ["EXITED", "Завершил участие по заявлению"],
  ]) {
    await button(member, "Управление").click();
    await dialog(admin).locator("[name=status]").selectOption(status);
    await dialog(admin).getByLabel("Основание").fill(reason);
    await button(dialog(admin), "Изменить статус").click();
    await dialog(admin).waitFor({ state: "hidden" });
    const data = await snapshot(admin);
    assert.equal(data.people.find((p) => p.id === "student-2").status, status);
  }
  const mentor = await pageFor("mentor");
  assert.ok(!(await snapshot(mentor)).people.some((p) => p.id === "student-2"));
});

test("07 · Публикация возможности, предпросмотр, обязательный ответ, сохранение условий ранее поданной заявки", async (t) => {
  const { pageFor, dateAt, startClock, advance } = await pilot(t);
  startClock();
  const admin = await pageFor("admin");
  await tab(admin, "Возможности");
  await button(admin, "Создать").click();
  const form = dialog(admin);
  const title = "Практикум резюме в Карьерном центре";
  await form.locator("[name=title]").fill(title);
  await form.locator("[name=category]").selectOption("career");
  await form.locator("[name=cost]").fill("1400");
  await form.locator("[name=quota]").fill("3");
  await form.locator("[name=owner]").selectOption("career");
  await form
    .locator("[name=description]")
    .fill("Проверьте резюме с консультантом. На встречу возьмите черновик.");
  await form.locator("[name=availableFrom]").fill(dateAt(-120));
  await form.locator("[name=availableTo]").fill(dateAt(7200));
  await form.locator("[name=perMemberLimit]").fill("2");
  await form.locator("[name=cancelHours]").fill("8");
  await form.locator("[name=faculties]").fill("Информационные технологии");
  await form.locator("[name=noShowPolicy]").selectOption("DEBIT");
  await form
    .locator("[name=questionLabel]")
    .fill("Какую стажировку вы выбрали?");
  await form.locator("[name=questionRequired]").check();
  await form.locator("[name=status]").selectOption("DRAFT");
  await form.locator("summary").click();
  await form.locator("summary").click();
  await button(form, "Предпросмотр карточки").click();
  await form.getByRole("heading", { name: title }).waitFor();
  await button(form, "Вернуться в редактор").click();
  assert.equal(await form.locator("[name=questionRequired]").isChecked(), true);
  assert.equal(await form.locator("[name=quota]").inputValue(), "3");
  await button(form, "Сохранить версию").click();
  await form.waitFor({ state: "hidden" });
  const student = await pageFor("student");
  await join(student);
  await tab(student, "Возможности");
  assert.equal(await student.getByRole("heading", { name: title }).count(), 0);
  const adminCard = admin
    .locator("article")
    .filter({ has: admin.getByRole("heading", { name: title }) });
  const edit = async (status, cost) => {
    await button(adminCard, "Изменить").click();
    await form.locator("[name=status]").selectOption(status);
    if (cost) {
      await form.locator("[name=cost]").fill(String(cost));
      await form.locator("[name=noShowPolicy]").selectOption("RELEASE");
    }
    await button(form, "Сохранить версию").click();
    await form.waitFor({ state: "hidden" });
  };
  await edit("PUBLISHED");
  await refresh(student);
  const card = student
    .locator("article")
    .filter({ has: student.getByRole("heading", { name: title }) });
  await button(card, "Подробнее").click();
  const apply = dialog(student);
  await button(apply, /Подать заявку/).click();
  assert.equal(
    await apply
      .locator("[name=answer]")
      .evaluate((el) => el.validity.valueMissing),
    true,
  );
  await apply.locator("[name=requested]").fill(dateAt(1440, false));
  await apply.locator("[name=answer]").fill("Инженерный анализ данных");
  await button(apply, /Подать заявку/).click();
  await apply.waitFor({ state: "hidden" });
  await edit("PAUSED", 2000);
  await edit("ARCHIVED");
  await refresh(student);
  const req = await openRequest(student, false, title);
  await req.getByText("Инженерный анализ данных", { exact: true }).waitFor();
  assert.equal((await snapshot(student)).applications[0].cost, 1400);
  await close(student);
  await tab(student, "Возможности");
  assert.equal(await student.getByRole("heading", { name: title }).count(), 0);
  const operator = await pageFor("operator");
  await openRequest(operator, true, title);
  await transition(operator, "ACCEPTED");
  await openRequest(operator, true, title);
  await transition(operator, "SCHEDULED", { slot: dateAt(35) });
  await advance(50);
  await refresh(operator);
  await openRequest(operator, true, title);
  await transition(operator, "NO_SHOW", {
    reason: "Неявка на согласованную консультацию",
  });
  const final = await balance(student, "career");
  assert.deepEqual(
    [final.available, final.reserved, final.spent],
    [8600, 0, 1400],
  );
});

test("08 · Корректировка, смысл CSV и Excel, настройки выгрузки, сверка и разбор сигнала", async (t) => {
  const { pageFor, db } = await pilot(t);
  // An isolated known incident allows all resolution controls to be tested repeatably.
  db.prepare("INSERT INTO anomalies VALUES(?,?,?,?,?,?)").run(
    "qa-incident",
    "career",
    "student-2",
    "NEW",
    "Учебная сверка операции",
    new Date().toISOString(),
  );
  const admin = await pageFor("admin");
  await tab(admin, "Баллы");
  await admin.getByLabel("Участник для журнала").selectOption("student-2");
  await button(admin, "Корректировка").click();
  const form = dialog(admin);
  await form.locator("[name=person]").selectOption("student-2");
  await form.locator("[name=category]").selectOption("career");
  await form.locator("[name=amount]").fill("-300");
  const note = "Решение демо-комиссии по учебной операции";
  await form.locator("[name=reason]").fill(note);
  await button(form, "Создать запись").click();
  await form.waitFor({ state: "hidden" });
  await admin.getByRole("cell", { name: note }).waitFor();
  await tab(admin, "Отчёты");
  for (const ext of ["csv", "xlsx"]) {
    await admin.locator("[name=from]").fill("2020-01-01");
    await admin.locator("[name=to]").fill("2099-12-31");
    await admin.locator("[name=category]").selectOption("career");
    await admin
      .locator("[name=faculty]")
      .selectOption("Информационные технологии");
    await admin.locator("[name=format]").selectOption(ext);
    const [download] = await Promise.all([
      admin.waitForEvent("download"),
      button(admin, "Сформировать отчёт").click(),
    ]);
    assert.equal(download.suggestedFilename(), "club-report." + ext);
    const file = await readFile(await download.path());
    if (ext === "csv") {
      const csv = file.toString("utf8");
      assert.ok(
        csv.includes(note) && csv.includes("-300") && csv.includes("student-2"),
      );
      assert.ok(!csv.includes("student-8"));
    } else {
      const sheet = await readSheet(file);
      const row = sheet.find((cells) => cells?.includes(note));
      assert.ok(row?.includes(-300), "Дельта должна быть числом");
      assert.ok(row?.includes(9700), "Остаток должен быть числом");
    }
  }
  await tab(admin, "Контроль");
  await button(admin, "Сверить баллы").click();
  await admin.getByText(/Расхождений: 0/).waitFor();
  for (const metric of [/Bitrix24/, /ЕУЗ/, /Ожидает отправки/]) {
    await button(admin, metric).click();
    await dialog(admin).waitFor();
    await close(admin);
  }
  const incident = admin
    .getByRole("row")
    .filter({ hasText: "Учебная сверка операции" });
  await button(incident, "Разобрать").click();
  await dialog(admin).locator("[name=status]").selectOption("IN_REVIEW");
  await dialog(admin)
    .locator("[name=reason]")
    .fill("Документы приняты к проверке");
  await button(dialog(admin), "Сохранить решение").click();
  await dialog(admin).waitFor({ state: "hidden" });
  const pending = admin
    .getByRole("row")
    .filter({ hasText: "Документы приняты к проверке" });
  await button(pending, "Разобрать").click();
  await dialog(admin).locator("[name=status]").selectOption("RESOLVED");
  await dialog(admin)
    .locator("[name=reason]")
    .fill("Суммы сверены по регистру");
  await button(dialog(admin), "Сохранить решение").click();
  await dialog(admin).waitFor({ state: "hidden" });
  await admin.getByRole("cell", { name: "Устранено" }).waitFor();
  for (const [status, badge] of [
    ["EXPECTED", "Объяснено"],
    ["ESCALATED", "Передано ИТ"],
  ]) {
    const marker = "Учебная заявка " + status;
    db.prepare("INSERT INTO anomalies VALUES(?,?,?,?,?,?)").run(
      "qa-" + status,
      "career",
      "student-2",
      "NEW",
      marker,
      new Date().toISOString(),
    );
    await refresh(admin);
    await button(
      admin.getByRole("row").filter({ hasText: marker }),
      "Разобрать",
    ).click();
    await dialog(admin).locator("[name=status]").selectOption(status);
    await dialog(admin)
      .locator("[name=reason]")
      .fill("Проверили учебный сигнал");
    await button(dialog(admin), "Сохранить решение").click();
    await dialog(admin).waitFor({ state: "hidden" });
    await admin.getByRole("cell", { name: badge, exact: true }).waitFor();
  }
});

test("09 · Все ролевые вкладки, переходы из обзора, настройки, настольная навигация, экономика", async (t) => {
  const { pageFor } = await pilot(t);
  for (const role of ["student", "mentor", "operator", "admin"]) {
    const page = await pageFor(role);
    const names = await nav(page).getByRole("button").allTextContents();
    for (const name of names) {
      await tab(page, name);
      assert.equal(
        await button(nav(page), name).getAttribute("aria-current"),
        "page",
      );
    }
    if (role !== "operator") {
      await tab(page, "Обзор");
      const shortcuts = page.locator(
        "button.stat, button.attention-row, button.person-tile",
      );
      const labels = await shortcuts.allTextContents();
      assert.ok(labels.length >= 4);
      for (let i = 0; i < labels.length; i++) {
        await tab(page, "Обзор");
        await shortcuts.nth(i).click();
        assert.ok(
          !page.url().endsWith("tab=overview"),
          "Переход из обзора: " + labels[i],
        );
      }
    }
    if (role === "admin") {
      await tab(page, "Обзор");
      await button(page, /План и экономика внедрения/).click();
      const fields = page.getByRole("spinbutton");
      assert.equal(await fields.count(), 9);
      for (const [i, value] of [
        "30",
        "50",
        "200",
        "50",
        "100",
        "3",
        "1000",
        "100",
        "400",
      ].entries()) {
        await fields.nth(i).fill(value);
      }
      assert.match(await page.locator(".cost-total").innerText(), /23\s?000/);
      await page.getByText("6 наставников", { exact: true }).waitFor();
      await tab(page, "Обзор");
      await button(page, "Управлять каталогом").click();
      assert.ok(page.url().endsWith("tab=opportunities"));
    }
    if (role === "student") {
      await tab(page, "Обзор");
      await button(page, /Весь каталог|Все возможности/).click();
      assert.ok(page.url().endsWith("tab=opportunities"));
      await tab(page, "Обзор");
      const clubLink = page.locator('a[href*="toptalentclub"]');
      assert.ok(
        (await clubLink.getAttribute("href")).startsWith(
          "https://mospolytech.ru/",
        ),
      );
    }
    const shell = page.locator(".sidebar");
    await button(shell, "Все разделы").click();
    assert.equal(
      await dialog(page).locator("button.section-link").count(),
      names.length,
    );
    await button(dialog(page), names.at(-1)).click();
    await dialog(page).waitFor({ state: "hidden" });
    await button(shell, "Главная").click();
    assert.equal(
      await button(nav(page), names[0]).getAttribute("aria-current"),
      "page",
    );
    await button(shell, "Настройки").click();
    const previous = await page
      .locator(".app-shell")
      .getAttribute("data-theme");
    await button(dialog(page), /Включить.*тему/).click();
    await close(page);
    assert.notEqual(
      await page.locator(".app-shell").getAttribute("data-theme"),
      previous,
    );
    await button(shell, /тема/i).click();
    assert.equal(
      await page.locator(".app-shell").getAttribute("data-theme"),
      previous,
    );
    await refresh(page);
    await button(shell, "Выйти").click();
    await button(page, /^Студент/).waitFor();
    assert.equal(
      (
        await page.request.get(new URL("/api/session", page.url()).href)
      ).status(),
      401,
    );
  }
});

test("10 · Справка: каждый ролевой сценарий, FAQ, поиск, очистка и все переходы к действию", async (t) => {
  const { pageFor } = await pilot(t);
  for (const role of ["student", "mentor", "operator", "admin"]) {
    const page = await pageFor(role);
    await tab(page, "Помощь");
    await page.getByRole("heading", { name: "Помощь по Клубу" }).waitFor();
    const expected = getHelpResults(role);
    assert.equal(
      expected.guides.length,
      { student: 7, mentor: 3, operator: 2, admin: 3 }[role],
    );
    assert.ok(expected.questions.length >= 1);
    const guides = page.getByRole("region", { name: "Инструкции" });
    const faq = page.getByRole("region", { name: "Частые вопросы" });
    assert.equal(
      await guides.locator(":scope > details > summary").count(),
      expected.guides.length,
    );
    for (const item of expected.guides) {
      const spec = guides
        .locator(":scope > details")
        .filter({ has: page.getByText(item.title, { exact: true }) });
      for (const [route, label] of item.actions) {
        await spec.locator(":scope > summary").click();
        assert.ok((await spec.locator("li").count()) >= 2);
        const links = await spec
          .getByRole("link")
          .evaluateAll((as) => as.map((a) => new URL(a.href).hostname));
        assert.ok(
          links.every(
            (host) =>
              host === "mospolytech.ru" || host.endsWith(".mospolytech.ru"),
          ),
        );
        await button(spec, label).click();
        assert.ok(page.url().endsWith("tab=" + route));
        await tab(page, "Помощь");
      }
    }
    for (const item of expected.questions) {
      const entry = faq
        .locator("details")
        .filter({ has: page.getByText(item.question, { exact: true }) });
      await entry.locator("summary").click();
      await entry.getByText(item.answer, { exact: true }).waitFor();
      await entry.locator("summary").click();
    }
    const search = page.getByRole("searchbox", { name: "Найти инструкцию" });
    if (role === "student") {
      await search.fill("КАРЬЕРНАЯ КОНСУЛЬТАЦИЯ");
      assert.equal(
        await guides.locator(":scope > details > summary").count(),
        1,
      );
      await guides
        .getByText("Карьерная консультация", { exact: true })
        .waitFor();
    }
    await search.fill("несуществующий материал 777");
    await page
      .getByText("Совпадений нет. Попробуйте другое слово.", { exact: true })
      .waitFor();
    await button(page, "Очистить поиск").click();
    assert.equal(await search.inputValue(), "");
    assert.ok(await search.evaluate((el) => document.activeElement === el));
  }
});

test("11 · Телефон 320/390 px: отсутствие горизонтального переполнения, нижнее меню, переходы, тема", async (t) => {
  const { pageFor } = await pilot(t);
  for (const width of [320, 390]) {
    for (const role of ["student", "mentor", "operator", "admin"]) {
      const page = await pageFor(role, { viewport: { width, height: 844 } });
      const mobile = page.getByRole("navigation", { name: "Навигация ЛК" });
      const names = await nav(page).getByRole("button").allTextContents();
      for (const name of names) {
        await tab(page, name);
        const widths = await page.evaluate(() => ({
          document: document.documentElement.scrollWidth,
          viewport: document.documentElement.clientWidth,
        }));
        assert.ok(
          widths.document <= widths.viewport,
          width + "px / " + role + " / " + name + " " + JSON.stringify(widths),
        );
      }
      await button(mobile, "Все разделы").click();
      await button(dialog(page), names.at(-1)).click();
      assert.ok(page.url().endsWith("tab=help"));
      await button(mobile, "Настройки").click();
      await button(dialog(page), /Включить.*тему/).click();
      await close(page);
      const theme = await page.locator(".app-shell").getAttribute("data-theme");
      await page.reload();
      await mobile.waitFor();
      assert.equal(
        await page.locator(".app-shell").getAttribute("data-theme"),
        theme,
      );
      await button(mobile, "Главная").click();
      assert.equal(
        await button(nav(page), names[0]).getAttribute("aria-current"),
        "page",
      );
      await button(mobile, "Выйти").click();
      await button(page, /^Студент/).waitFor();
    }
  }
});

test("12 · Встраивание в ЛК: повтор загрузки, четыре роли, изоляция оформления, истечение сессии", async (t) => {
  const { pageFor } = await pilot(t);
  const page = await pageFor("student", { embedded: true });
  const hostTitle = page.getByRole("heading", {
    name: "Тестовая оболочка личного кабинета",
  });
  const hostButton = button(page, "Сменить тестовую роль");
  const style = () =>
    Promise.all([
      hostTitle.evaluate(
        (el) => getComputedStyle(el).fontFamily + getComputedStyle(el).color,
      ),
      hostButton.evaluate((el) => getComputedStyle(el).backgroundColor),
    ]);
  const original = await style();
  await page.route("**/api/snapshot", (route) => route.abort());
  await button(page, "student").click();
  await button(page, "Повторить загрузку").waitFor();
  await page.unroute("**/api/snapshot");
  await button(page, "Повторить загрузку").click();
  await nav(page).waitFor();
  assert.deepEqual(await style(), original);
  assert.equal(
    await page
      .getByRole("navigation", { name: "Оболочка личного кабинета" })
      .count(),
    0,
  );
  assert.equal(
    await page.getByRole("navigation", { name: "Навигация ЛК" }).count(),
    0,
  );
  for (const role of ["mentor", "operator", "admin", "student"]) {
    await hostButton.click();
    await button(page, role).click();
    await nav(page).waitFor();
    await refresh(page);
    await tab(page, "Помощь");
    await page.getByRole("heading", { name: "Помощь по Клубу" }).waitFor();
    assert.deepEqual(await style(), original);
  }
  await page.context().clearCookies();
  await button(page, "Обновить данные").click();
  await button(page, "Повторить загрузку").waitFor();
  assert.equal(await nav(page).count(), 0);
});

test("13 · Закрытая самостоятельная отмена: обращение студента, перенос оператором, повторное обращение и возврат", async (t) => {
  const { pageFor, startClock, dateAt } = await pilot(t);
  startClock();
  const admin = await pageFor("admin");
  await button(await categoryCard(admin, "career"), "Изменить").click();
  await dialog(admin).locator("[name=cancelHours]").fill("24");
  await button(dialog(admin), "Сохранить версию").click();
  await dialog(admin).waitFor({ state: "hidden" });
  const student = await pageFor("student");
  await join(student);
  await applyFor(student);
  const operator = await pageFor("operator");
  await openRequest(operator, true);
  await transition(operator, "ACCEPTED");
  await openRequest(operator, true);
  await transition(operator, "SCHEDULED", { slot: dateAt(50) });
  for (const [kind, message] of [
    ["RESCHEDULE", "Прошу другое время после лабораторной"],
    ["CANCEL", "Прошу отменить согласованное время"],
  ]) {
    await refresh(student);
    const request = await openRequest(student);
    assert.equal(await button(request, "Отменить и вернуть резерв").count(), 0);
    await request
      .getByText("Попросить оператора о переносе или отмене", { exact: true })
      .click();
    await request.locator("[name=kind]").selectOption(kind);
    await request.locator("[name=message]").fill(message);
    await button(request, "Передать оператору").click();
    await request.waitFor({ state: "hidden" });
    const submitted = (await snapshot(student)).applications[0];
    assert.equal(submitted.changeStatus, "OPEN");
    assert.equal((await balance(student, "career")).reserved, 5000);
    await refresh(operator);
    await openRequest(operator, true);
    await dialog(operator).getByText(message, { exact: true }).waitFor();
    await transition(
      operator,
      kind === "RESCHEDULE" ? "SCHEDULED" : "CANCELLED",
      kind === "RESCHEDULE"
        ? { slot: dateAt(120), reason: "Согласовано новое время" }
        : { reason: "По обращению студента" },
    );
    assert.equal(
      (await snapshot(student)).applications[0].changeStatus,
      "HANDLED",
    );
  }
  assert.equal((await balance(student, "career")).available, 10000);
});

test("14 · Работа с заявками в пределах подразделения, служебная запись, решение администратора", async (t) => {
  const { pageFor } = await pilot(t);
  const student = await pageFor("student");
  await join(student);
  await applyFor(student, "dpo", "Хочу программу по моделированию");
  await applyFor(student, "career", "Интересует кадровый резерв");
  const operator = await pageFor("operator");
  assert.equal(await operator.locator("button.application-row").count(), 1);
  assert.equal((await snapshot(operator)).applications[0].category, "career");
  await openRequest(operator, true);
  await button(dialog(operator), "Добавить комментарий").click();
  await dialog(operator).locator("[name=visibility]").selectOption("INTERNAL");
  await dialog(operator)
    .locator("[name=text]")
    .fill("Проверить свободный слот специалиста");
  await button(dialog(operator), "Сохранить комментарий").click();
  await dialog(operator).waitFor({ state: "hidden" });
  await openRequest(operator, true);
  await button(dialog(operator), "Редактировать").click();
  await dialog(operator)
    .locator("[name=text]")
    .fill("Специалист подтвердил свободный слот");
  await button(dialog(operator), "Сохранить новую версию").click();
  await dialog(operator).waitFor({ state: "hidden" });
  const studentData = await snapshot(student);
  assert.ok(
    !JSON.stringify(studentData).includes(
      "Специалист подтвердил свободный слот",
    ),
  );
  await openRequest(operator, true);
  await button(dialog(operator), "Удалить").click();
  await dialog(operator).locator("[name=reason]").fill("Вопрос закрыт");
  await button(dialog(operator), "Скрыть комментарий").click();
  await dialog(operator).waitFor({ state: "hidden" });
  const admin = await pageFor("admin");
  await tab(admin, "Заявки");
  assert.equal(await admin.locator("button.application-row").count(), 2);
  const dpo = studentData.applications.find((a) => a.category === "dpo");
  await admin
    .locator("button.application-row")
    .filter({ hasText: dpo.title })
    .click();
  await transition(admin, "REJECTED", {
    reason: "Группа на выбранный курс уже укомплектована",
  });
  assert.equal((await balance(student, "dpo")).available, 30000);
  assert.equal((await balance(student, "career")).reserved, 5000);
});

test("15 · Тренажёры четырёх ролей: выбор, неверный ответ, разбор, следующий вопрос и повтор", async (t) => {
  const { pageFor } = await pilot(t);
  let courses = 0;
  for (const role of ["student", "mentor", "operator", "admin"]) {
    const page = await pageFor(role);
    await tab(page, "Помощь");
    const before = await snapshot(page);
    for (const guide of getHelpResults(role).guides) {
      const questions = getPractice(guide.id);
      if (!questions?.length) continue;
      courses++;
      const entry = page
        .getByRole("region", { name: "Инструкции" })
        .locator(":scope > details")
        .filter({ has: page.getByText(guide.title, { exact: true }) });
      await entry.locator(":scope > summary").click();
      const practice = entry.locator("details").filter({
        has: page.getByText("Потренироваться на примере", { exact: true }),
      });
      await practice.locator("summary").click();
      assert.equal(
        await button(practice, "Проверить ответ").isDisabled(),
        true,
      );
      for (const [index, q] of questions.entries()) {
        await practice
          .getByRole("group", { name: new RegExp("^" + (index + 1) + " из ") })
          .waitFor();
        if (index === 0) {
          await practice
            .getByRole("radio", {
              name: q.options[(q.correct + 1) % q.options.length],
              exact: true,
            })
            .check();
          await button(practice, "Проверить ответ").click();
          await practice.getByText(/^Попробуйте ещё раз/).waitFor();
        }
        await practice
          .getByRole("radio", { name: q.options[q.correct], exact: true })
          .check();
        await button(practice, "Проверить ответ").click();
        await practice.getByText(/^Верно\./).waitFor();
        if (guide.id === "career" && index === 0)
          await screen(page, "06-career-practice");
        await button(
          practice,
          index === questions.length - 1
            ? "Пройти ещё раз"
            : "Следующая ситуация",
        ).click();
      }
      assert.equal(
        await practice.getByRole("radio", { checked: true }).count(),
        0,
      );
      assert.ok(
        await practice
          .locator("legend")
          .evaluate((el) => document.activeElement === el),
      );
      await entry.locator(":scope > summary").click();
    }
    const after = await snapshot(page);
    assert.deepEqual(after.applications, before.applications);
    assert.deepEqual(after.ledger, before.ledger);
  }
  assert.equal(courses, 5);
});

test("16 · Состояния каталога: недостаточный баланс, приём ещё не открыт, срок истёк, квота исчерпана", async (t) => {
  const { pageFor, db, dateAt } = await pilot(t);
  const student = await pageFor("student");
  await join(student);
  const admin = await pageFor("admin");
  await tab(admin, "Баллы");
  await button(admin, "Корректировка").click();
  await dialog(admin).locator("[name=person]").selectOption("student-1");
  await dialog(admin).locator("[name=category]").selectOption("career");
  await dialog(admin).locator("[name=amount]").fill("-6000");
  await dialog(admin)
    .locator("[name=reason]")
    .fill("Проверка ограничения остатка");
  await button(dialog(admin), "Создать запись").click();
  await dialog(admin).waitFor({ state: "hidden" });
  const checkBlocked = async (label) => {
    await refresh(student);
    const card = await categoryCard(student, "career");
    if (label) await card.getByText(label, { exact: true }).waitFor();
    await button(card, "Подробнее").click();
    assert.equal(await button(dialog(student), /Подать заявку/).count(), 0);
  };
  await checkBlocked();
  await dialog(student)
    .getByText(/Недостаточно доступных баллов/)
    .waitFor();
  await close(student);
  const edit = async (start, end) => {
    await button(await categoryCard(admin, "career"), "Изменить").click();
    await dialog(admin).locator("[name=availableFrom]").fill(start);
    await dialog(admin).locator("[name=availableTo]").fill(end);
    await dialog(admin).locator("[name=cost]").fill("2500");
    await dialog(admin).locator("[name=quota]").fill("1");
    await button(dialog(admin), "Сохранить версию").click();
    await dialog(admin).waitFor({ state: "hidden" });
  };
  await edit(dateAt(300), dateAt(1800));
  await checkBlocked("Скоро откроется");
  await close(student);
  await edit(dateAt(-3000), dateAt(-600));
  await checkBlocked("Приём завершён");
  await close(student);
  await edit("", "");
  const version = (await snapshot(admin)).opportunities.find(
    (o) => o.id === "career",
  ).version;
  const peer = { id: "student-2", role: "student" };
  const body = { opportunity: "career", version };
  command(db, peer, "qa-seat-fixture-001", { action: "apply", body }, () =>
    mutate(db, peer, "apply", body),
  );
  await checkBlocked();
  assert.equal(
    (await snapshot(student)).opportunities.find((o) => o.id === "career")
      .remaining,
    0,
  );
  assert.equal((await snapshot(student)).applications.length, 0);
});

test("17 · Нативный диалог, повторная активная заявка, новая встреча из календаря и иллюстрация на входе", async (t) => {
  const { pageFor, dateAt } = await pilot(t);
  const student = await pageFor("student");
  await button(await categoryCard(student, "career"), "Подробнее").click();
  await button(dialog(student), "Посмотреть приглашение").click();
  await student.waitForURL(/tab=overview/);
  await button(student, /^Вступить в Клуб$/i).click();
  const bounds = await dialog(student).boundingBox();
  await student.mouse.click(bounds.x + 2, bounds.y + bounds.height / 2);
  await dialog(student).waitFor();
  await student.mouse.click(bounds.x - 12, bounds.y + bounds.height / 2);
  await dialog(student).waitFor({ state: "hidden" });
  await join(student);
  await applyFor(student);
  await button(await categoryCard(student, "career"), "Подробнее").click();
  const existing = dialog(student);
  assert.equal(await button(existing, /Подать заявку/).count(), 0);
  await button(existing, /Открыть заявку/).click();
  await dialog(student).getByText("На рассмотрении", { exact: true }).waitFor();
  assert.equal((await snapshot(student)).applications.length, 1);
  assert.equal((await balance(student, "career")).reserved, 5000);
  await close(student);
  const mentor = await pageFor("mentor");
  await tab(mentor, "Встречи");
  await button(mentor, "Запланировать").click();
  await dialog(mentor).locator("[name=person]").selectOption("student-2");
  await dialog(mentor).locator("[name=date]").fill(dateAt(300));
  await dialog(mentor)
    .locator("[name=topic]")
    .fill("Встреча через календарь наставника");
  await button(dialog(mentor), "Запланировать").click();
  await dialog(mentor).waitFor({ state: "hidden" });
  const meeting = mentor
    .locator(".application-row")
    .filter({ hasText: "Встреча через календарь наставника" });
  assert.equal(await button(meeting, "Проведена").isDisabled(), true);
  await meeting.locator("strong").first().waitFor();
  await button(student.locator(".sidebar"), "Выйти").click();
  await button(student, /^Студент/).waitFor();
  const art = student.locator(".login-art");
  await art.evaluate((image) => image.decode());
  assert.equal(await art.getAttribute("src"), "/club-assets/club-portal.webp");
  const credits = student.getByRole("link", { name: "Об иллюстрации" });
  const [creditPage] = await Promise.all([
    student.context().waitForEvent("page"),
    credits.click(),
  ]);
  await creditPage
    .getByRole("heading", { name: "Об иллюстрации", exact: true })
    .waitFor();
  const external = await creditPage
    .locator("a[href^='https://']")
    .evaluateAll((as) => as.map((a) => new URL(a.href).hostname));
  assert.ok(external.includes("mospolytech.ru"));
  await creditPage.getByRole("link", { name: "Клуб лидеров" }).click();
  await button(creditPage, /^Студент/).waitFor();
  const univ = student.getByRole("link", {
    name: "Московский Политех",
    exact: true,
  });
  assert.equal(await univ.getAttribute("href"), "https://mospolytech.ru/");
  assert.equal(
    await student
      .getByRole("link", { name: "Личный кабинет", exact: true })
      .getAttribute("href"),
    "https://e.mospolytech.ru/",
  );
});

test("18 · Потеря ответа после подачи: повтор доставки создаёт одну заявку и один резерв", async (t) => {
  const { pageFor } = await pilot(t);
  const student = await pageFor("student");
  await join(student);
  const keys = [];
  await student.route("**/api/commands/apply", async (route) => {
    keys.push(await route.request().headerValue("idempotency-key"));
    if (keys.length === 1) {
      const committed = await route.fetch();
      assert.equal(committed.status(), 200);
      await route.abort("connectionreset");
    } else {
      await route.continue();
    }
  });
  await applyFor(student);
  assert.equal(keys.length, 2);
  assert.ok(keys[0] && keys[0] === keys[1]);
  const data = await snapshot(student);
  assert.equal(data.applications.length, 1);
  assert.equal(data.ledger.filter((r) => r.type === "RESERVE").length, 1);
  assert.equal((await balance(student, "career")).reserved, 5000);
});
