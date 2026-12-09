import { command, mutate } from "./store.mjs";
export const DEMO_USERS = {
  student: {
    id: "student-1",
    name: "Александра Демонстрационная",
    role: "student",
    scope: [],
  },
  mentor: {
    id: "mentor-1",
    name: "Елена Примерова",
    role: "mentor",
    scope: [],
  },
  operator: {
    id: "operator-1",
    name: "Оператор карьерного центра",
    role: "operator",
    scope: ["career"],
  },
  admin: {
    id: "admin-1",
    name: "Администратор Клуба",
    role: "admin",
    scope: [],
  },
};

export function demoAccount(key, expanded = false) {
  if (typeof key !== "string" || !Object.hasOwn(DEMO_USERS, key)) return null;
  const user = DEMO_USERS[key];
  if (!expanded || key !== "operator") return user;
  return {
    ...user,
    name: "Оператор услуг Клуба",
    scope: ["career", "dpo", "merch", "club"],
  };
}

const daysFromToday = (days, hour = 10) => {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + days);
  day.setUTCHours(hour - 3, 0, 0, 0);
  return day.toISOString();
};

export function addExamples(db) {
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
  command(db, { id: "demo-setup" }, "mentoring-examples-v2", {}, () => {
    for (const [id, name] of [
      ["mentor-3", "Ольга Чертёжная"],
      ["mentor-4", "Денис Проектный"],
      ["mentor-5", "Вера Практикова"],
    ])
      db.prepare("INSERT INTO staff VALUES(?,?,'mentor','[]')").run(id, name);

    // Sample members enter through the same command that opens all five allowances.
    const roster = [
      ["Иван Модельный", "Машиностроение", "261-112", 3],
      ["Анна Учебная", "Информационные технологии", "261-329", 1],
      ["Никита Макетный", "Транспорт", "261-212", 2],
      ["Валерия Примерная", "Урбанистика и городское хозяйство", "261-415", 4],
      ["Максим Пилотный", "Экономика и управление", "261-515", 5],
      ["Ева Проектная", "Машиностроение", "261-115", 3],
      ["Тимофей Учебный", "Экономика и управление", "261-511", 5],
      ["Нина Зачётная", "Урбанистика и городское хозяйство", "261-416", 4],
    ];
    roster.forEach(([name, faculty, group, mentor], i) => {
      const id = "student-" + (i + 9);
      db.prepare(
        "INSERT INTO people VALUES(?,?,?,?,?,?,?,0,1,'OFFERED',?,NULL)",
      ).run(id, name, faculty, group, 87 + i, 92, 0, "mentor-" + mentor);
      mutate(db, { id, role: "student" }, "accept", {});
    });

    const history = [
      [
        2,
        -21,
        "Знакомство и учебные цели",
        "Определили интерес к анализу данных.",
        "Выбрать две проектные команды и узнать требования к новичкам.",
      ],
      [
        2,
        -8,
        "Первая задача в проекте",
        "Сравнили проекты и выбрали задачу по визуализации.",
        "Показать прототип руководителю команды на следующей встрече.",
      ],
      [
        10,
        -5,
        "Резюме для стажировки",
        "Сформулировали результат учебного проекта в двух предложениях.",
        "Загрузить портфолио и запросить обратную связь в центре карьеры.",
      ],
      [
        8,
        -16,
        "Транспортная лаборатория",
        "Составили список доступных практических занятий.",
        "Уточнить расписание вводного инструктажа.",
      ],
      [
        9,
        -12,
        "Выбор инженерного проекта",
        "Остановились на разработке корпуса устройства.",
        "Подготовить эскиз с двумя вариантами крепления.",
      ],
      [
        14,
        -4,
        "Подготовка к защите",
        "Провели пробное выступление и сократили вводную часть.",
        "Проверить хронометраж доклада на репетиции команды.",
      ],
      [
        12,
        -9,
        "Карта городской среды",
        "Выбрали объект наблюдения и согласовали критерии оценки.",
        "Нанести три проблемных участка на карту района.",
      ],
      [
        13,
        -7,
        "Проверка идеи проекта",
        "Разделили гипотезы о пользователях и расходах.",
        "Провести три интервью по согласованному списку вопросов.",
      ],
      [
        15,
        -3,
        "План развития на семестр",
        "Согласовали две цели и способ оценки результата.",
        "Подготовить календарь контрольных точек до конца недели.",
      ],
    ];
    for (const [student, day, topic, outcome, nextStep] of history) {
      const pid = "student-" + student;
      const mentor = db
        .prepare("SELECT mentor FROM people WHERE id=?")
        .get(pid).mentor;
      const id = "demo-completed-" + student + "-" + Math.abs(day);
      db.prepare("INSERT INTO meetings VALUES(?,?,?,?,?,'SCHEDULED')").run(
        id,
        pid,
        mentor,
        daysFromToday(day),
        topic,
      );
      mutate(db, { id: mentor, role: "mentor" }, "complete-meeting", {
        id,
        outcome,
        nextStep,
      });
      db.prepare(
        "UPDATE service_results SET created=? WHERE kind='meeting' AND entity=?",
      ).run(daysFromToday(day, 11), id);
    }
    db.prepare("UPDATE meetings SET date=? WHERE id='meeting-demo'").run(
      daysFromToday(3, 14),
    );
    for (const [index, student] of [10, 11, 14, 16, 15].entries()) {
      const pid = "student-" + student;
      const mentor = db
        .prepare("SELECT mentor FROM people WHERE id=?")
        .get(pid).mentor;
      mutate(db, { id: mentor, role: "mentor" }, "meeting", {
        person: pid,
        date: daysFromToday(index + 2, 12),
        topic: [
          "Разбор портфолио",
          "План лабораторной работы",
          "Репетиция защиты",
          "Маршрут полевых наблюдений",
          "Контрольные точки проекта",
        ][index],
      });
    }
    const sample = mutate(db, { id: "student-10", role: "student" }, "apply", {
      opportunity: "career",
      version: 1,
      comment: "Как показать учебный проект в резюме?",
    });
    mutate(db, operator, "transition", { id: sample.id, status: "ACCEPTED" });
    db.prepare(
      "UPDATE applications SET status='SCHEDULED',slot=?,created=? WHERE id=?",
    ).run(daysFromToday(-2, 15), daysFromToday(-5), sample.id);
    mutate(db, operator, "transition", {
      id: sample.id,
      status: "COMPLETED",
      outcome: "Разобрали два проекта и подготовили краткое резюме.",
      nextStep: "Отправить резюме на три подходящие стажировки.",
    });
    return { ready: true };
  });
}
