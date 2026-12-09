import {
  createDatabase,
  randomUUID,
  commandFingerprint,
  bitrixConfigured,
} from "./platform.mjs";
export const CATEGORIES = {
  development: { title: "Карта развития", limit: 20000 },
  dpo: { title: "Дополнительное образование", limit: 30000 },
  career: { title: "Карьера", limit: 10000 },
  merch: { title: "Мерч Политеха", limit: 10000 },
  mentoring: { title: "Наставничество", limit: 30000 },
};
export const POLICY = "draft-order-v2-2026";
export function dateTime(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(
      value,
    ) ||
    !Number.isFinite(Date.parse(value))
  )
    fail(400, "Дата должна содержать часовой пояс");
  const parts = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/,
  );
  const [year, month, day, hour, minute, second] = parts
    .slice(1)
    .map((v) => Number(v || 0));
  const days = [
    31,
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > days[month - 1] ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    fail(400, "Несуществующая календарная дата или время");
  return new Date(value).toISOString();
}
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
export function openStore(filename = ":memory:") {
  const db = createDatabase(filename);
  db.exec(`PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS staff(id TEXT PRIMARY KEY,name TEXT NOT NULL,role TEXT NOT NULL,scope TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY,name TEXT NOT NULL,faculty TEXT NOT NULL,grp TEXT,math INTEGER,physics INTEGER,informatics INTEGER,olympiad INTEGER DEFAULT 0,verified INTEGER DEFAULT 0,status TEXT NOT NULL,mentor TEXT,policy TEXT);
 CREATE TABLE IF NOT EXISTS official_requests(person TEXT PRIMARY KEY REFERENCES people(id),reference TEXT UNIQUE NOT NULL,verifiedBy TEXT NOT NULL,verifiedAt TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS opportunities(id TEXT PRIMARY KEY,version INTEGER NOT NULL,title TEXT NOT NULL,category TEXT NOT NULL,cost INTEGER NOT NULL CHECK(cost>=0),quota INTEGER NOT NULL CHECK(quota>=0),owner TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,image TEXT);
 CREATE TABLE IF NOT EXISTS applications(id TEXT PRIMARY KEY,person TEXT NOT NULL REFERENCES people(id),opportunity TEXT NOT NULL REFERENCES opportunities(id),version INTEGER NOT NULL,title TEXT NOT NULL,category TEXT NOT NULL,cost INTEGER NOT NULL,status TEXT NOT NULL,owner TEXT NOT NULL,requested TEXT,slot TEXT,comment TEXT,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,person TEXT NOT NULL REFERENCES people(id),category TEXT NOT NULL,type TEXT NOT NULL,available INTEGER NOT NULL,reserved INTEGER NOT NULL,spent INTEGER NOT NULL,application TEXT,reason TEXT NOT NULL,actor TEXT NOT NULL,created TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS immutable_ledger_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT,'Ledger is immutable'); END;
 CREATE TRIGGER IF NOT EXISTS immutable_ledger_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT,'Ledger is immutable'); END;
 CREATE TABLE IF NOT EXISTS commands(actor TEXT NOT NULL,key TEXT NOT NULL,hash TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(actor,key));
 CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,entity TEXT,detail TEXT NOT NULL,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS comment_revisions(comment TEXT NOT NULL,revision INTEGER NOT NULL,text TEXT NOT NULL,deleted INTEGER NOT NULL,actor TEXT NOT NULL,reason TEXT,created TEXT NOT NULL,PRIMARY KEY(comment,revision));
 CREATE TABLE IF NOT EXISTS mentorship_history(id TEXT PRIMARY KEY,person TEXT NOT NULL,previous TEXT,current TEXT NOT NULL,actor TEXT NOT NULL,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY,person TEXT NOT NULL,text TEXT NOT NULL,entity TEXT,read INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,person TEXT NOT NULL REFERENCES people(id),application TEXT,visibility TEXT NOT NULL,text TEXT NOT NULL,actor TEXT NOT NULL,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS meetings(id TEXT PRIMARY KEY,person TEXT NOT NULL REFERENCES people(id),mentor TEXT NOT NULL,date TEXT NOT NULL,topic TEXT NOT NULL,status TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS service_results(kind TEXT NOT NULL,entity TEXT NOT NULL,outcome TEXT NOT NULL,nextStep TEXT NOT NULL,actor TEXT NOT NULL,created TEXT NOT NULL,PRIMARY KEY(kind,entity));
 CREATE TABLE IF NOT EXISTS service_requests(application TEXT PRIMARY KEY REFERENCES applications(id),kind TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL,created TEXT NOT NULL,handled TEXT);
 CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,type TEXT NOT NULL,entity TEXT NOT NULL,payload TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'PENDING',attempts INTEGER NOT NULL DEFAULT 0,lastError TEXT,remoteId TEXT,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS anomalies(id TEXT PRIMARY KEY,type TEXT NOT NULL,person TEXT NOT NULL,status TEXT NOT NULL,reason TEXT,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS opportunity_config(opportunity TEXT PRIMARY KEY,config TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS application_answers(application TEXT PRIMARY KEY,answer TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS opportunity_versions(opportunity TEXT NOT NULL,version INTEGER NOT NULL,snapshot TEXT NOT NULL,created TEXT NOT NULL,PRIMARY KEY(opportunity,version));
 CREATE TABLE IF NOT EXISTS application_terms(application TEXT PRIMARY KEY,snapshot TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS crm_links(entity TEXT PRIMARY KEY,remoteId TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS ledger_person_category ON ledger(person,category);
 `);
  return db;
}
const now = () => new Date().toISOString();
const id = () => randomUUID();
export function audit(db, u, action, entity, detail = {}) {
  db.prepare("INSERT INTO audit VALUES(?,?,?,?,?,?)").run(
    id(),
    u.id,
    action,
    entity,
    JSON.stringify(detail),
    now(),
  );
}
function notifyMember(db, p, text, entity) {
  db.prepare("INSERT INTO notifications VALUES(?,?,?,?,0,?)").run(
    id(),
    p,
    text,
    entity,
    now(),
  );
}
export function enqueue(db, type, entity, payload) {
  const pending = db
    .prepare(
      "SELECT id FROM outbox WHERE type=? AND entity=? AND status='PENDING'",
    )
    .get(type, entity);
  if (pending) {
    db.prepare("UPDATE outbox SET payload=? WHERE id=?").run(
      JSON.stringify(payload),
      pending.id,
    );
    return;
  }
  db.prepare(
    "INSERT INTO outbox(id,type,entity,payload,created) VALUES(?,?,?,?,?)",
  ).run(id(), type, entity, JSON.stringify(payload), now());
}
export function command(db, u, key, payload, fn) {
  if (typeof key !== "string" || key.length < 8 || key.length > 120)
    fail(400, "Нужен корректный Idempotency-Key");
  const hash = commandFingerprint(payload);
  db.exec("BEGIN IMMEDIATE");
  try {
    const old = db
      .prepare("SELECT * FROM commands WHERE actor=? AND key=?")
      .get(u.id, key);
    if (old) {
      if (old.hash !== hash)
        fail(409, "Ключ уже использован для другой команды");
      db.exec("COMMIT");
      return JSON.parse(old.result);
    }
    const result = fn();
    db.prepare("INSERT INTO commands VALUES(?,?,?,?)").run(
      u.id,
      key,
      hash,
      JSON.stringify(result),
    );
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function eligible(p) {
  return (
    !!p.verified &&
    ((p.math >= 85 && (p.physics >= 85 || p.informatics >= 85)) || !!p.olympiad)
  );
}
export function balances(db, person) {
  return Object.entries(CATEGORIES).map(([category, c]) => {
    const sums = db
      .prepare(
        "SELECT COALESCE(SUM(available),0) available,COALESCE(SUM(reserved),0) reserved,COALESCE(SUM(spent),0) spent FROM ledger WHERE person=? AND category=?",
      )
      .get(person, category);
    return { category, ...c, ...sums };
  });
}
function entry(db, u, person, category, type, a, r, s, application, reason) {
  db.prepare("INSERT INTO ledger VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(
    id(),
    person,
    category,
    type,
    a,
    r,
    s,
    application || null,
    reason,
    u.id,
    now(),
  );
  if (!["system", "seed"].includes(u.id))
    enqueue(db, "member", person, { balanceChanged: true });
}
function person(db, p) {
  return (
    db.prepare("SELECT * FROM people WHERE id=?").get(p) ||
    fail(404, "Участник не найден")
  );
}
function accessPerson(db, u, p) {
  if (
    u.role === "admin" ||
    (u.role === "student" && u.id === p) ||
    (u.role === "mentor" && person(db, p).mentor === u.id)
  )
    return;
  fail(403, "Нет доступа к участнику");
}
function admin(u) {
  if (u.role !== "admin") fail(403, "Требуются права администратора");
}
function mentorIsFull(db, mentorId, personId) {
  return (
    !!mentorId &&
    db
      .prepare(
        "SELECT COUNT(*) n FROM people WHERE mentor=? AND status='ACTIVE' AND id<>?",
      )
      .get(mentorId, personId).n >= 6
  );
}
function releaseProvisionalMentor(db, u, p) {
  if (mentorIsFull(db, p.mentor, p.id)) {
    db.prepare("UPDATE people SET mentor=NULL WHERE id=?").run(p.id);
    audit(db, u, "mentor.capacity", p.id, { previous: p.mentor });
  }
}
const text = (v, name, max = 3000) => {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    fail(400, `Заполните поле «${name}» (до ${max} знаков)`);
  return v.trim();
};
const integer = (v, name, min = 0, max = 100000) => {
  if (!Number.isSafeInteger(v) || v < min || v > max)
    fail(400, `Некорректное значение: ${name}`);
  return v;
};

export function opportunityConfig(db, oid) {
  const row = db
    .prepare("SELECT config FROM opportunity_config WHERE opportunity=?")
    .get(oid);
  return row
    ? JSON.parse(row.config)
    : {
        availableFrom: null,
        availableTo: null,
        faculties: [],
        perMemberLimit: 10,
        cancelHours: 0,
        noShowPolicy: "RELEASE",
        questionLabel: "",
        questionRequired: false,
      };
}
function validateOpportunityConfig(b) {
  const availableFrom = b.availableFrom ? dateTime(b.availableFrom) : null,
    availableTo = b.availableTo ? dateTime(b.availableTo) : null;
  if (availableFrom && availableTo && availableFrom >= availableTo)
    fail(400, "Конец доступности должен быть позже начала");
  const faculties = Array.isArray(b.faculties) ? b.faculties : [];
  if (
    faculties.some((x) => typeof x !== "string" || x.length > 200) ||
    faculties.length > 30
  )
    fail(400, "Некорректный список факультетов");
  const perMemberLimit =
    b.perMemberLimit === undefined
      ? 10
      : integer(b.perMemberLimit, "Лимит на участника", 1, 100);
  const cancelHours =
    b.cancelHours === undefined
      ? 0
      : integer(b.cancelHours, "Срок отмены", 0, 720);
  const noShowPolicy = b.noShowPolicy || "RELEASE";
  if (!["RELEASE", "DEBIT"].includes(noShowPolicy))
    fail(400, "Некорректное правило неявки");
  const questionLabel = b.questionLabel || "";
  if (typeof questionLabel !== "string" || questionLabel.length > 300)
    fail(400, "Вопрос слишком длинный");
  return {
    availableFrom,
    availableTo,
    faculties,
    perMemberLimit,
    cancelHours,
    noShowPolicy,
    questionLabel,
    questionRequired: !!questionLabel && b.questionRequired === true,
  };
}

function saveResult(db, kind, entity, actor, body) {
  const outcome = body.outcome ? text(body.outcome, "Результат", 1000) : "";
  const nextStep = body.nextStep
    ? text(body.nextStep, "Следующий шаг", 500)
    : "";
  if (outcome || nextStep)
    db.prepare("INSERT INTO service_results VALUES(?,?,?,?,?,?)").run(
      kind,
      entity,
      outcome,
      nextStep,
      actor,
      now(),
    );
}

function checkStartTime(db, personId, mentorId, date, currentId) {
  const otherMeeting = db
    .prepare(
      "SELECT 1 FROM meetings WHERE status='SCHEDULED' AND (person=? OR mentor=?) AND id<>? AND julianday(date)=julianday(?)",
    )
    .get(personId, mentorId, currentId, date);
  const otherService = db
    .prepare(
      "SELECT 1 FROM applications WHERE status='SCHEDULED' AND person=? AND id<>? AND julianday(slot)=julianday(?)",
    )
    .get(personId, currentId, date);
  if (otherMeeting || otherService)
    fail(409, "На это время уже назначена встреча");
}

export function mutate(db, u, action, b, policyId = POLICY) {
  for (const key of [
    "id",
    "person",
    "application",
    "opportunity",
    "mentor",
    "category",
    "status",
    "visibility",
  ])
    if (
      b[key] !== undefined &&
      (typeof b[key] !== "string" || b[key].length > 150)
    )
      fail(400, "Некорректное поле " + key);
  switch (action) {
    case "offer": {
      admin(u);
      if (
        !Array.isArray(b.people) ||
        b.people.length > 1000 ||
        !b.people.length
      )
        fail(400, "Выберите от 1 до 1000 кандидатов");
      const items = [...new Set(b.people)].map((pid) => {
        if (typeof pid !== "string")
          return {
            id: null,
            status: "ERROR",
            reason: "Некорректный идентификатор",
          };
        const p = db.prepare("SELECT * FROM people WHERE id=?").get(pid);
        if (!p)
          return { id: pid, status: "ERROR", reason: "Участник не найден" };
        if (!eligible(p))
          return {
            id: pid,
            status: "ERROR",
            reason: "Нет верифицированного основания",
          };
        if (p.status !== "ELIGIBLE")
          return {
            id: pid,
            status: "SKIPPED",
            reason: "Предложение уже обработано",
          };
        db.prepare("UPDATE people SET status='OFFERED' WHERE id=?").run(pid);
        enqueue(db, "member", pid, { status: "OFFERED" });
        return { id: pid, status: "SUCCESS" };
      });
      audit(db, u, action, "batch", { items });
      return { items };
    }
    case "accept": {
      if (u.role !== "student") fail(403, "Действие доступно студенту");
      const p = person(db, u.id);
      if (p.status === "ACTIVE") return { status: "ACTIVE" };
      if (
        policyId !== POLICY &&
        !db.prepare("SELECT 1 FROM official_requests WHERE person=?").get(u.id)
      )
        fail(409, "Ожидается сверка заявления приёмной комиссией");
      if (p.status !== "OFFERED" || !eligible(p))
        fail(409, "Нет подтверждённого предложения");
      releaseProvisionalMentor(db, u, p);
      db.prepare("UPDATE people SET status='ACTIVE',policy=? WHERE id=?").run(
        policyId,
        u.id,
      );
      for (const [cat, c] of Object.entries(CATEGORIES))
        entry(
          db,
          u,
          u.id,
          cat,
          "INITIAL",
          c.limit,
          0,
          0,
          null,
          "Стартовые лимиты · " + policyId,
        );
      audit(db, u, action, u.id);
      enqueue(db, "member", u.id, { status: "ACTIVE", policy: policyId });
      return { status: "ACTIVE" };
    }
    case "decline": {
      if (u.role !== "student" || person(db, u.id).status !== "OFFERED")
        fail(409, "Нет действующего предложения");
      db.prepare("UPDATE people SET status='DECLINED' WHERE id=?").run(u.id);
      audit(db, u, action, u.id);
      enqueue(db, "member", u.id, { status: "DECLINED" });
      return { status: "DECLINED" };
    }
    case "apply": {
      if (u.role !== "student" || person(db, u.id).status !== "ACTIVE")
        fail(403, "Необходимо активное членство");
      const o = db
        .prepare("SELECT * FROM opportunities WHERE id=?")
        .get(b.opportunity);
      if (!o || o.status !== "PUBLISHED") fail(409, "Возможность недоступна");
      const config = opportunityConfig(db, o.id);
      const at = now();
      if (
        (config.availableFrom && at < config.availableFrom) ||
        (config.availableTo && at > config.availableTo)
      )
        fail(409, "Приём заявок вне окна доступности");
      const member = person(db, u.id);
      if (config.faculties.length && !config.faculties.includes(member.faculty))
        fail(403, "Возможность недоступна вашему факультету");
      const memberCount = db
        .prepare(
          "SELECT COUNT(*) n FROM applications WHERE person=? AND opportunity=? AND status NOT IN ('CANCELLED','REJECTED','NO_SHOW')",
        )
        .get(u.id, o.id).n;
      if (memberCount >= config.perMemberLimit)
        fail(409, "Достигнут лимит заявок участника");
      const answer = typeof b.answer === "string" ? b.answer.trim() : "";
      if (
        config.demoCatalog &&
        o.category === "merch" &&
        config.questionRequired &&
        config.questionLabel === "Желаемый размер" &&
        (!answer || answer.length > 40)
      )
        fail(400, "Укажите желаемый размер (до 40 знаков)");
      if (answer.length > 3000 || (config.questionRequired && !answer))
        fail(400, "Заполните дополнительный вопрос");
      if (b.version !== o.version)
        fail(409, "Условия изменились. Обновите карточку");
      if (
        db
          .prepare(
            "SELECT id FROM anomalies WHERE person=? AND status IN ('NEW','IN_REVIEW')",
          )
          .get(u.id)
      )
        fail(409, "Требуется завершить сверку баллов");
      const count = db
        .prepare(
          "SELECT COUNT(*) n FROM applications WHERE opportunity=? AND status NOT IN ('CANCELLED','REJECTED','NO_SHOW')",
        )
        .get(o.id).n;
      if (count >= o.quota) fail(409, "Свободных мест больше нет");
      if (
        db
          .prepare(
            "SELECT id FROM applications WHERE person=? AND opportunity=? AND status IN ('SUBMITTED','ACCEPTED','SCHEDULED')",
          )
          .get(u.id, o.id)
      )
        fail(409, "У вас уже есть заявка на эту возможность");
      const balance = balances(db, u.id).find((x) => x.category === o.category);
      if (balance.available < o.cost)
        fail(409, "Недостаточно баллов в этом направлении");
      const comment = typeof b.comment === "string" ? b.comment.trim() : "";
      if (comment.length > 3000) fail(400, "Комментарий слишком длинный");
      const requested = typeof b.requested === "string" ? b.requested : "";
      if (requested) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(requested))
          fail(400, "Некорректная дата");
        dateTime(requested + "T00:00:00+03:00");
      }
      const aid = id();
      db.prepare(
        "INSERT INTO applications VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        aid,
        u.id,
        o.id,
        o.version,
        o.title,
        o.category,
        o.cost,
        "SUBMITTED",
        o.owner,
        requested,
        null,
        comment,
        now(),
      );
      db.prepare("INSERT INTO application_terms VALUES(?,?)").run(
        aid,
        JSON.stringify({ ...o, config }),
      );
      db.prepare("INSERT INTO application_answers VALUES(?,?)").run(
        aid,
        answer,
      );
      entry(
        db,
        u,
        u.id,
        o.category,
        "RESERVE",
        -o.cost,
        o.cost,
        0,
        aid,
        "Заявка на возможность",
      );
      audit(db, u, action, aid, { opportunity: o.id, cost: o.cost });
      enqueue(db, "application", aid, { person: u.id, status: "SUBMITTED" });
      return { id: aid };
    }
    case "request-change": {
      const a = db
        .prepare("SELECT person,status FROM applications WHERE id=?")
        .get(b.id);
      if (!a || u.role !== "student" || a.person !== u.id)
        fail(403, "Обращение доступно владельцу заявки");
      if (a.status !== "SCHEDULED")
        fail(409, "Обратиться по поводу времени можно после назначения");
      if (!["RESCHEDULE", "CANCEL"].includes(b.kind))
        fail(400, "Выберите перенос или отмену");
      const message = text(b.message, "Сообщение оператору", 500);
      const previous = db
        .prepare("SELECT status FROM service_requests WHERE application=?")
        .get(b.id);
      if (previous?.status === "OPEN")
        fail(409, "Оператор уже получил ваше обращение");
      db.prepare(
        "INSERT INTO service_requests VALUES(?,?,?,'OPEN',?,NULL) ON CONFLICT(application) DO UPDATE SET kind=excluded.kind,message=excluded.message,status='OPEN',created=excluded.created,handled=NULL",
      ).run(b.id, b.kind, message, now());
      audit(db, u, action, b.id, { kind: b.kind, message });
      enqueue(db, "application", b.id, { changeRequest: b.kind });
      return { status: "OPEN" };
    }
    case "transition": {
      const a = db.prepare("SELECT * FROM applications WHERE id=?").get(b.id);
      if (!a) fail(404, "Заявка не найдена");
      const terms = db
        .prepare("SELECT snapshot FROM application_terms WHERE application=?")
        .get(a.id);
      const config = terms ? JSON.parse(terms.snapshot).config || {} : {};
      const student = u.role === "student" && a.person === u.id;
      const operator = u.role === "operator" && u.scope.includes(a.owner);
      if (!student && !operator && u.role !== "admin")
        fail(403, "Заявка вне области доступа");
      if (
        student &&
        b.status === "CANCELLED" &&
        a.slot &&
        config.cancelHours &&
        Date.parse(a.slot) - Date.now() < config.cancelHours * 3600000
      )
        fail(409, "Самостоятельная отмена закрыта. Обратитесь к оператору");
      if (student && b.status !== "CANCELLED")
        fail(403, "Вы можете только отменить собственную заявку");
      const allowed = {
        SUBMITTED: ["ACCEPTED", "REJECTED", "CANCELLED"],
        ACCEPTED: ["SCHEDULED", "REJECTED", "CANCELLED"],
        SCHEDULED: ["SCHEDULED", "COMPLETED", "CANCELLED", "NO_SHOW"],
      };
      if (!allowed[a.status]?.includes(b.status))
        fail(409, "Недопустимый переход статуса");
      let newSlot = null;
      if (b.status === "SCHEDULED") {
        newSlot = dateTime(b.slot);
        if (Date.parse(newSlot) <= Date.now())
          fail(400, "Назначьте встречу на будущее");
        if (a.status === "SCHEDULED") {
          text(b.reason, "Причина переноса", 500);
          if (Date.parse(newSlot) === Date.parse(a.slot))
            fail(409, "Выберите новое время");
        }
        checkStartTime(db, a.person, null, newSlot, a.id);
      }
      if (
        ["COMPLETED", "NO_SHOW"].includes(b.status) &&
        (!a.slot || Date.parse(a.slot) > Date.now())
      )
        fail(409, "Зафиксировать результат можно после начала встречи");
      if (b.status === "COMPLETED")
        saveResult(db, "application", a.id, u.id, b);
      if (["REJECTED", "NO_SHOW", "CANCELLED"].includes(b.status))
        text(b.reason, "Причина");
      if (
        b.status === "COMPLETED" ||
        (b.status === "NO_SHOW" && config.noShowPolicy === "DEBIT")
      )
        entry(
          db,
          u,
          a.person,
          a.category,
          "DEBIT",
          0,
          -a.cost,
          a.cost,
          a.id,
          b.status === "NO_SHOW" ? "Неявка: " + b.reason : "Услуга оказана",
        );
      if (
        ["CANCELLED", "REJECTED"].includes(b.status) ||
        (b.status === "NO_SHOW" && config.noShowPolicy !== "DEBIT")
      )
        entry(
          db,
          u,
          a.person,
          a.category,
          "RELEASE",
          a.cost,
          -a.cost,
          0,
          a.id,
          b.reason,
        );
      db.prepare(
        "UPDATE applications SET status=?,slot=COALESCE(?,slot) WHERE id=?",
      ).run(b.status, newSlot, a.id);
      if (a.status === "SCHEDULED")
        db.prepare(
          "UPDATE service_requests SET status='HANDLED',handled=? WHERE application=? AND status='OPEN'",
        ).run(now(), a.id);
      audit(db, u, action, a.id, {
        from: a.status,
        to: b.status,
        ...(newSlot ? { previousSlot: a.slot, slot: newSlot } : {}),
        reason: b.reason || null,
      });
      notifyMember(
        db,
        a.person,
        "Обновлён статус заявки «" + a.title + "»",
        a.id,
      );
      enqueue(db, "application", a.id, { status: b.status });
      return { status: b.status };
    }
    case "comment": {
      const visibility = b.visibility;
      if (!["INTERNAL", "STUDENT_VISIBLE"].includes(visibility))
        fail(400, "Выберите видимость");
      if (u.role === "student") fail(403, "Комментарий создаёт сотрудник");
      if (u.role === "operator") {
        const a = db
          .prepare("SELECT * FROM applications WHERE id=?")
          .get(b.application);
        if (!a || a.person !== b.person || !u.scope.includes(a.owner))
          fail(403, "Нет доступа к заявке");
      } else accessPerson(db, u, b.person);
      const cid = id();
      db.prepare("INSERT INTO comments VALUES(?,?,?,?,?,?,?)").run(
        cid,
        b.person,
        b.application || null,
        visibility,
        text(b.text, "Комментарий"),
        u.id,
        now(),
      );
      db.prepare("INSERT INTO comment_revisions VALUES(?,1,?,0,?,NULL,?)").run(
        cid,
        b.text,
        u.id,
        now(),
      );
      if (visibility === "STUDENT_VISIBLE")
        notifyMember(
          db,
          b.person,
          "Новая рекомендация от команды Клуба",
          b.application || cid,
        );
      audit(db, u, action, cid, { visibility, person: b.person });
      return { id: cid };
    }
    case "edit-comment":
    case "delete-comment": {
      const c = db.prepare("SELECT * FROM comments WHERE id=?").get(b.id);
      if (!c) fail(404, "Комментарий не найден");
      if (u.role === "student" || (u.role !== "admin" && c.actor !== u.id))
        fail(403, "Изменяет автор или администратор");
      if (u.role === "operator") {
        const a = db
          .prepare("SELECT * FROM applications WHERE id=?")
          .get(c.application);
        if (!a || !u.scope.includes(a.owner)) fail(403, "Нет доступа");
      } else accessPerson(db, u, c.person);
      const old = db
        .prepare(
          "SELECT * FROM comment_revisions WHERE comment=? ORDER BY revision DESC LIMIT 1",
        )
        .get(c.id);
      if (old?.deleted) fail(409, "Комментарий уже удалён");
      const deleting = action === "delete-comment";
      const value = deleting ? c.text : text(b.text, "Комментарий");
      if (deleting) text(b.reason, "Причина удаления");
      if (!old)
        db.prepare(
          "INSERT INTO comment_revisions VALUES(?,1,?,0,?,NULL,?)",
        ).run(c.id, c.text, c.actor, c.created);
      const revision = (old?.revision || 1) + 1;
      db.prepare("INSERT INTO comment_revisions VALUES(?,?,?,?,?,?,?)").run(
        c.id,
        revision,
        value,
        deleting ? 1 : 0,
        u.id,
        b.reason || null,
        now(),
      );
      if (!deleting)
        db.prepare("UPDATE comments SET text=? WHERE id=?").run(value, c.id);
      audit(db, u, action, c.id, {
        revision,
        visibility: c.visibility,
        reason: b.reason || null,
      });
      return { ok: true, revision };
    }
    case "read-notification": {
      if (u.role !== "student") fail(403, "Действие доступно участнику");
      const n = db
        .prepare("SELECT * FROM notifications WHERE id=? AND person=?")
        .get(b.id, u.id);
      if (!n) fail(404, "Сообщение не найдено");
      db.prepare("UPDATE notifications SET read=1 WHERE id=?").run(n.id);
      return { ok: true };
    }
    case "meeting": {
      if (!["mentor", "admin"].includes(u.role))
        fail(403, "Нужны права наставника");
      accessPerson(db, u, b.person);
      const date = dateTime(b.date);
      if (!Number.isFinite(Date.parse(date)) || Date.parse(date) < Date.now())
        fail(400, "Назначьте встречу на будущее");
      const mentorId = person(db, b.person).mentor;
      if (!mentorId) fail(409, "Сначала назначьте наставника");
      checkStartTime(db, b.person, mentorId, date, "");
      const mid = id();
      db.prepare("INSERT INTO meetings VALUES(?,?,?,?,?,?)").run(
        mid,
        b.person,
        mentorId,
        date,
        text(b.topic, "Тема", 500),
        "SCHEDULED",
      );
      audit(db, u, action, mid);
      notifyMember(db, b.person, "Назначена встреча с наставником", mid);
      return { id: mid };
    }
    case "reschedule-meeting": {
      const m = db.prepare("SELECT * FROM meetings WHERE id=?").get(b.id);
      if (!m) fail(404, "Встреча не найдена");
      if (u.role !== "admin" && (u.role !== "mentor" || m.mentor !== u.id))
        fail(403, "Нет доступа");
      accessPerson(db, u, m.person);
      if (m.status !== "SCHEDULED") fail(409, "Встреча уже закрыта");
      const date = dateTime(b.date);
      if (Date.parse(date) < Date.now())
        fail(400, "Назначьте встречу на будущее");
      text(b.reason, "Причина переноса");
      if (Date.parse(date) === Date.parse(m.date))
        fail(409, "Выберите новое время");
      checkStartTime(db, m.person, m.mentor, date, m.id);
      db.prepare("UPDATE meetings SET date=? WHERE id=?").run(date, b.id);
      audit(db, u, action, b.id, {
        before: m.date,
        after: date,
        reason: b.reason,
      });
      notifyMember(
        db,
        m.person,
        "Изменилось время встречи с наставником",
        m.id,
      );
      return { ok: true };
    }
    case "complete-meeting": {
      const m = db.prepare("SELECT * FROM meetings WHERE id=?").get(b.id);
      if (!m) fail(404, "Встреча не найдена");
      if (u.role !== "admin" && (u.role !== "mentor" || m.mentor !== u.id))
        fail(403, "Нет доступа");
      accessPerson(db, u, m.person);
      if (m.status !== "SCHEDULED") fail(409, "Встреча уже завершена");
      if (Date.parse(m.date) > Date.now())
        fail(409, "Зафиксировать результат можно после начала встречи");
      saveResult(db, "meeting", m.id, u.id, b);
      db.prepare("UPDATE meetings SET status='COMPLETED' WHERE id=?").run(b.id);
      audit(db, u, action, b.id);
      notifyMember(
        db,
        m.person,
        "Наставник отметил встречу как проведённую",
        m.id,
      );
      return { status: "COMPLETED" };
    }
    case "assign": {
      admin(u);
      if (
        !db
          .prepare("SELECT id FROM staff WHERE id=? AND role='mentor'")
          .get(b.mentor)
      )
        fail(400, "Неизвестный наставник");
      const previousMentor = person(db, b.person).mentor;
      if (mentorIsFull(db, b.mentor, b.person))
        fail(409, "Достигнут лимит 6 участников");
      db.prepare("UPDATE people SET mentor=? WHERE id=?").run(
        b.mentor,
        b.person,
      );
      db.prepare("INSERT INTO mentorship_history VALUES(?,?,?,?,?,?)").run(
        id(),
        b.person,
        previousMentor,
        b.mentor,
        u.id,
        now(),
      );
      audit(db, u, action, b.person, {
        mentor: b.mentor,
        previous: previousMentor,
      });
      enqueue(db, "member", b.person, { mentor: b.mentor });
      return { ok: true };
    }
    case "membership": {
      admin(u);
      const p = person(db, b.person);
      const allowed = {
        ACTIVE: ["SUSPENDED", "EXITED"],
        SUSPENDED: ["ACTIVE", "EXITED"],
      };
      if (!allowed[p.status]?.includes(b.status))
        fail(409, "Недопустимый переход членства");
      text(b.reason, "Основание");
      if (b.status === "ACTIVE") releaseProvisionalMentor(db, u, p);
      if (b.status === "EXITED") {
        if (
          db
            .prepare(
              "SELECT COUNT(*) n FROM applications WHERE person=? AND status IN ('SUBMITTED','ACCEPTED','SCHEDULED')",
            )
            .get(p.id).n
        )
          fail(409, "Сначала закройте активные заявки");
        for (const bal of balances(db, p.id))
          if (bal.available)
            entry(
              db,
              u,
              p.id,
              bal.category,
              "EXPIRE",
              -bal.available,
              0,
              0,
              null,
              b.reason,
            );
      }
      db.prepare("UPDATE people SET status=? WHERE id=?").run(b.status, p.id);
      audit(db, u, action, p.id, {
        from: p.status,
        to: b.status,
        reason: b.reason,
      });
      enqueue(db, "member", p.id, { status: b.status });
      return { ok: true };
    }
    case "opportunity": {
      admin(u);
      const oid = b.id || id();
      const old = db.prepare("SELECT * FROM opportunities WHERE id=?").get(oid);
      const category = b.category;
      if (!CATEGORIES[category]) fail(400, "Неизвестное направление");
      const cost = integer(b.cost, "Стоимость", 0, CATEGORIES[category].limit);
      const quota = integer(b.quota, "Квота", 1, 10000);
      const owner = text(b.owner, "Подразделение", 100);
      if (!["career", "dpo", "club", "merch"].includes(owner))
        fail(400, "Неизвестное подразделение");
      if (!["DRAFT", "PUBLISHED", "PAUSED", "ARCHIVED"].includes(b.status))
        fail(400, "Некорректный статус");
      if (old?.status === "ARCHIVED")
        fail(409, "Архивная карточка неизменяема");
      const live = db
        .prepare(
          "SELECT COUNT(*) n FROM applications WHERE opportunity=? AND status NOT IN ('CANCELLED','REJECTED','NO_SHOW')",
        )
        .get(oid).n;
      if (quota < live) fail(409, "Квота меньше числа действующих заявок");
      const config = validateOpportunityConfig(b);
      if (old && old.title === b.title && old.category === category) {
        const original = opportunityConfig(db, oid);
        if (original.demoCatalog) config.demoCatalog = original.demoCatalog;
      }
      const values = [
        oid,
        (old?.version || 0) + 1,
        text(b.title, "Название", 150),
        category,
        cost,
        quota,
        owner,
        text(b.description, "Описание", 5000),
        b.status,
        old?.image || "development",
      ];
      db.prepare(
        "INSERT INTO opportunities VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,title=excluded.title,category=excluded.category,cost=excluded.cost,quota=excluded.quota,owner=excluded.owner,description=excluded.description,status=excluded.status",
      ).run(...values);
      db.prepare(
        "INSERT INTO opportunity_config VALUES(?,?) ON CONFLICT(opportunity) DO UPDATE SET config=excluded.config",
      ).run(oid, JSON.stringify(config));
      db.prepare("INSERT INTO opportunity_versions VALUES(?,?,?,?)").run(
        oid,
        values[1],
        JSON.stringify({
          ...db.prepare("SELECT * FROM opportunities WHERE id=?").get(oid),
          config,
        }),
        now(),
      );
      audit(db, u, action, oid, { before: old || null, after: values });
      enqueue(db, "opportunity", oid, { version: values[1] });
      return { id: oid };
    }
    case "adjust": {
      admin(u);
      const p = person(db, b.person);
      if (p.status !== "ACTIVE")
        fail(409, "Корректировка доступна активному участнику");
      if (!CATEGORIES[b.category]) fail(400, "Выберите направление");
      integer(b.amount, "Сумма", -100000, 100000);
      if (!b.amount) fail(400, "Сумма не может быть нулевой");
      const reason = text(b.reason, "Основание");
      const bal = balances(db, p.id).find((x) => x.category === b.category);
      if (
        bal.available + b.amount < 0 ||
        bal.available + bal.reserved + bal.spent + b.amount > bal.limit
      )
        fail(409, "Корректировка выходит за лимит направления");
      entry(
        db,
        u,
        p.id,
        b.category,
        "ADJUSTMENT",
        b.amount,
        0,
        0,
        null,
        reason,
      );
      audit(db, u, action, p.id, {
        amount: b.amount,
        reason,
        category: b.category,
      });
      enqueue(db, "member", p.id, { adjustment: b.amount });
      return { ok: true };
    }
    case "reconcile": {
      admin(u);
      const issues = [];
      for (const p of db.prepare("SELECT id FROM people").all()) {
        for (const bal of balances(db, p.id)) {
          const reserved = db
            .prepare(
              "SELECT COALESCE(SUM(cost),0) n FROM applications WHERE person=? AND category=? AND status IN ('SUBMITTED','ACCEPTED','SCHEDULED')",
            )
            .get(p.id, bal.category).n;
          if (
            reserved !== bal.reserved ||
            bal.available < 0 ||
            bal.reserved < 0 ||
            bal.spent < 0 ||
            bal.available + bal.reserved + bal.spent > bal.limit
          )
            issues.push({ person: p.id, category: bal.category });
        }
      }
      for (const issue of issues)
        if (
          !db
            .prepare(
              "SELECT id FROM anomalies WHERE person=? AND type=? AND status IN ('NEW','IN_REVIEW')",
            )
            .get(issue.person, issue.category)
        )
          db.prepare("INSERT INTO anomalies VALUES(?,?,?,?,?,?)").run(
            id(),
            issue.category,
            issue.person,
            "NEW",
            "Расхождение лимита или резерва",
            now(),
          );
      audit(db, u, action, "ledger", { issues });
      return {
        issues,
        checked: db.prepare("SELECT COUNT(*) n FROM people").get().n,
      };
    }
    case "resolve-anomaly": {
      admin(u);
      const a = db.prepare("SELECT * FROM anomalies WHERE id=?").get(b.id);
      if (!a) fail(404, "Сигнал не найден");
      if (!["NEW", "IN_REVIEW"].includes(a.status))
        fail(409, "Сигнал уже закрыт");
      if (
        !["IN_REVIEW", "EXPECTED", "RESOLVED", "ESCALATED"].includes(b.status)
      )
        fail(400, "Некорректный исход");
      text(b.reason, "Результат проверки");
      if (CATEGORIES[a.type] && ["RESOLVED", "EXPECTED"].includes(b.status)) {
        const bal = balances(db, a.person).find((x) => x.category === a.type);
        const reserved = db
          .prepare(
            "SELECT COALESCE(SUM(cost),0) n FROM applications WHERE person=? AND category=? AND status IN ('SUBMITTED','ACCEPTED','SCHEDULED')",
          )
          .get(a.person, a.type).n;
        if (
          reserved !== bal.reserved ||
          Math.min(bal.available, bal.reserved, bal.spent) < 0 ||
          bal.available + bal.reserved + bal.spent > bal.limit
        )
          fail(
            409,
            "Расхождение ещё не устранено. Передайте сигнал ИТ или продолжите проверку",
          );
      }
      db.prepare("UPDATE anomalies SET status=?,reason=? WHERE id=?").run(
        b.status,
        b.reason,
        b.id,
      );
      audit(db, u, action, b.id, { status: b.status, reason: b.reason });
      return { ok: true };
    }
    default:
      fail(404, "Команда не найдена");
  }
}
export function snapshot(db, u, { mode = "demo", policyReference = "" } = {}) {
  let people = [];
  if (u.role === "admin")
    people = db.prepare("SELECT * FROM people ORDER BY name").all();
  if (u.role === "student") people = [person(db, u.id)];
  if (u.role === "mentor")
    people = db
      .prepare(
        "SELECT * FROM people WHERE mentor=? AND status IN ('ACTIVE','SUSPENDED') ORDER BY name",
      )
      .all(u.id);
  let applications = db
    .prepare(
      "SELECT a.*,r.outcome,r.nextStep,q.kind AS changeKind,q.message AS changeMessage,q.status AS changeStatus FROM applications a LEFT JOIN service_results r ON r.kind='application' AND r.entity=a.id LEFT JOIN service_requests q ON q.application=a.id ORDER BY a.created DESC",
    )
    .all();
  applications = applications.filter(
    (a) =>
      u.role === "admin" ||
      (u.role === "student" && a.person === u.id) ||
      (u.role === "operator" && u.scope.includes(a.owner)) ||
      (u.role === "mentor" && people.some((p) => p.id === a.person)),
  );
  if (u.role === "operator") {
    people = [...new Set(applications.map((a) => a.person))].map((pid) => {
      const p = person(db, pid);
      return {
        id: p.id,
        name: p.name,
        faculty: p.faculty,
        grp: p.grp,
        status: p.status,
      };
    });
  }
  applications = applications.map((a) => ({
    ...a,
    terms: JSON.parse(
      db
        .prepare("SELECT snapshot FROM application_terms WHERE application=?")
        .get(a.id)?.snapshot || "{}",
    ),
    answer:
      db
        .prepare("SELECT answer FROM application_answers WHERE application=?")
        .get(a.id)?.answer || "",
  }));
  const ids = new Set(people.map((p) => p.id));
  const comments = db
    .prepare("SELECT * FROM comments ORDER BY created DESC")
    .all()
    .filter(
      (c) =>
        ids.has(c.person) &&
        !db
          .prepare(
            "SELECT deleted FROM comment_revisions WHERE comment=? ORDER BY revision DESC LIMIT 1",
          )
          .get(c.id)?.deleted &&
        (u.role !== "student" || c.visibility === "STUDENT_VISIBLE") &&
        (u.role !== "operator" ||
          applications.some((a) => a.id === c.application)),
    );
  const visibleIds = JSON.stringify([...ids]);
  const ledger =
    u.role === "operator"
      ? []
      : u.role === "admin"
        ? db
            .prepare("SELECT * FROM ledger ORDER BY created DESC,rowid DESC")
            .all()
        : db
            .prepare(
              "SELECT * FROM ledger WHERE person IN (SELECT value FROM json_each(?)) ORDER BY created DESC,rowid DESC",
            )
            .all(visibleIds);
  // The role-filtered snapshot already contains these entries. Sum once for the whole registry.
  const summaries = new Map(
    people.map((p) => [
      p.id,
      Object.fromEntries(
        Object.entries(CATEGORIES).map(([category, c]) => [
          category,
          { category, ...c, available: 0, reserved: 0, spent: 0 },
        ]),
      ),
    ]),
  );
  for (const entry of ledger) {
    const sum = summaries.get(entry.person)?.[entry.category];
    if (sum) {
      sum.available += entry.available;
      sum.reserved += entry.reserved;
      sum.spent += entry.spent;
    }
  }
  const opportunities = db
    .prepare("SELECT * FROM opportunities ORDER BY rowid")
    .all()
    .filter((o) => u.role === "admin" || o.status === "PUBLISHED")
    .map((o) => ({
      ...o,
      ...opportunityConfig(db, o.id),
      remaining:
        o.quota -
        db
          .prepare(
            "SELECT COUNT(*) n FROM applications WHERE opportunity=? AND status NOT IN ('CANCELLED','REJECTED','NO_SHOW')",
          )
          .get(o.id).n,
    }));
  if (u.role === "mentor")
    people = people.map(
      ({ id, name, faculty, grp, status, mentor, policy }) => ({
        id,
        name,
        faculty,
        grp,
        status,
        mentor,
        policy,
      }),
    );
  const accessibleOpportunities = opportunities.filter(
    (o) =>
      u.role !== "student" ||
      !o.faculties.length ||
      o.faculties.includes(people[0]?.faculty),
  );
  return {
    notifications:
      u.role === "student"
        ? db
            .prepare(
              "SELECT * FROM notifications WHERE person=? ORDER BY created DESC LIMIT 100",
            )
            .all(u.id)
        : [],
    staff: db
      .prepare("SELECT id,name,role FROM staff WHERE role='mentor'")
      .all()
      .filter(
        (s) =>
          u.role === "admin" ||
          (u.role === "mentor" && s.id === u.id) ||
          (u.role === "student" && people.some((p) => p.mentor === s.id)),
      ),
    user: u,
    policy:
      mode === "production" ? policyReference || "Ожидает утверждения" : POLICY,
    categories: CATEGORIES,
    people: people.map((p) => ({
      ...p,
      balances: u.role === "operator" ? [] : Object.values(summaries.get(p.id)),
    })),
    opportunities: accessibleOpportunities,
    applications,
    comments,
    ledger,
    meetings: db
      .prepare(
        "SELECT m.*,r.outcome,r.nextStep FROM meetings m LEFT JOIN service_results r ON r.kind='meeting' AND r.entity=m.id ORDER BY m.date",
      )
      .all()
      .filter((m) => ids.has(m.person) && u.role !== "operator"),
    anomalies:
      u.role === "admin"
        ? db.prepare("SELECT * FROM anomalies ORDER BY created DESC").all()
        : [],
    audit:
      u.role === "admin"
        ? db.prepare("SELECT * FROM audit ORDER BY rowid DESC LIMIT 100").all()
        : [],
    integration: {
      bitrix:
        mode === "production" && bitrixConfigured()
          ? "CONFIGURED"
          : "NOT_CONNECTED",
      identity: mode === "production" ? "JWT_CONFIGURED" : "DEMO",
      pending:
        u.role === "admin"
          ? db
              .prepare("SELECT COUNT(*) n FROM outbox WHERE status<>'SENT'")
              .get().n
          : undefined,
    },
    features: {
      earning: false,
      activationOpen: mode === "demo" || Boolean(policyReference.trim()),
      requestVerified:
        mode === "demo" ||
        (u.role === "student" &&
          !!db
            .prepare("SELECT 1 FROM official_requests WHERE person=?")
            .get(u.id)),
    },
    serverTime: now(),
  };
}
export function seed(db) {
  db.prepare(
    "INSERT OR IGNORE INTO staff VALUES('mentor-1','Елена Примерова','mentor','[]'),('mentor-2','Алексей Пилотный','mentor','[]')",
  ).run();
  if (db.prepare("SELECT COUNT(*) n FROM people").get().n) return;
  const rows = [
    [
      "student-1",
      "Александра Демонстрационная",
      "Информационные технологии",
      "261-321",
      92,
      0,
      96,
      0,
      1,
      "OFFERED",
      "mentor-1",
      null,
    ],
    [
      "student-2",
      "Михаил Тестовый",
      "Информационные технологии",
      "261-322",
      88,
      90,
      0,
      0,
      1,
      "ACTIVE",
      "mentor-1",
      POLICY,
    ],
    [
      "student-3",
      "Дарья Учебная",
      "Машиностроение",
      "261-111",
      87,
      91,
      0,
      0,
      1,
      "ELIGIBLE",
      null,
      null,
    ],
    [
      "student-4",
      "Артём Примерный",
      "Информационные технологии",
      "261-323",
      84,
      0,
      99,
      0,
      1,
      "ELIGIBLE",
      null,
      null,
    ],
    [
      "student-5",
      "Софья Пилотная",
      "Транспорт",
      "261-211",
      90,
      95,
      0,
      0,
      1,
      "ELIGIBLE",
      null,
      null,
    ],
    [
      "student-6",
      "Илья Макетный",
      "Информационные технологии",
      "261-324",
      0,
      0,
      0,
      1,
      1,
      "ELIGIBLE",
      null,
      null,
    ],
    [
      "student-7",
      "Мария Сценарная",
      "Машиностроение",
      "261-112",
      86,
      88,
      0,
      0,
      0,
      "ELIGIBLE",
      null,
      null,
    ],
    [
      "student-8",
      "Егор Проверочный",
      "Транспорт",
      "261-212",
      89,
      92,
      0,
      0,
      1,
      "ACTIVE",
      "mentor-2",
      POLICY,
    ],
  ];
  for (const row of rows)
    db.prepare("INSERT INTO people VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
      ...row,
    );
  const system = { id: "system" };
  for (const p of rows.filter((x) => x[9] === "ACTIVE"))
    for (const [cat, c] of Object.entries(CATEGORIES))
      entry(
        db,
        system,
        p[0],
        cat,
        "INITIAL",
        c.limit,
        0,
        0,
        null,
        "Стартовые лимиты (синтетический пример)",
      );
  const offers = [
    [
      "development",
      "Индивидуальная карта развития",
      "development",
      20000,
      40,
      "club",
      "Разберите с экспертом цели на семестр и составьте письменный план с первыми шагами.",
      "development",
    ],
    [
      "dpo",
      "Программа дополнительного образования",
      "dpo",
      15000,
      24,
      "dpo",
      "Программа из согласованного каталога. Допуск и наличие мест подтверждает оператор; одна или две программы в пределах лимита 30 000.",
      "dpo",
    ],
    [
      "career",
      "Карьерная консультация",
      "career",
      5000,
      18,
      "career",
      "Резюме, стажировки и подготовка к первой встрече с работодателем. Индивидуальная консультация с карьерным специалистом.",
      "career",
    ],
    [
      "merch",
      "Получение университетского мерча",
      "merch",
      3000,
      70,
      "merch",
      "Фирменная продукция Университета. Ассортимент и место получения подтверждает оператор.",
      "merch",
    ],
    [
      "mentoring",
      "Встреча с наставником",
      "mentoring",
      5000,
      60,
      "club",
      "Подготовьте вопрос об учёбе или проекте. С наставником вы договоритесь о следующем шаге и дате контакта.",
      "mentoring",
    ],
  ];
  for (const o of offers)
    db.prepare("INSERT INTO opportunities VALUES(?,1,?,?,?,?,?,?,?,?)").run(
      o[0],
      o[1],
      o[2],
      o[3],
      o[4],
      o[5],
      o[6],
      "PUBLISHED",
      o[7],
    );
  db.prepare("INSERT INTO meetings VALUES(?,?,?,?,?,?)").run(
    "meeting-demo",
    "student-2",
    "mentor-1",
    "2027-01-12T12:00:00+03:00",
    "Первые шаги в проектной деятельности",
    "SCHEDULED",
  );
}
