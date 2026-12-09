import { setCsrf } from "./session.js";
import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  House,
  SlidersHorizontal,
  SquaresFour,
  GraduationCap,
  Trophy,
  Briefcase,
  Users,
  Files,
  CalendarBlank,
  Notebook,
  CheckCircle,
  ShieldCheck,
  WarningCircle,
  LockKey,
  SignOut,
  Sun,
  Moon,
  ArrowSquareOut,
  ArrowsClockwise,
  ArrowRight,
  MagnifyingGlass,
  Plus,
  X,
} from "@phosphor-icons/react";
import {
  api,
  execute,
  roles,
  live,
  eligible,
  fmt,
  date,
  Badge,
  Icon,
  Stat,
  Card,
  Empty,
  Table,
  Balances,
  Ledger,
} from "./shared.jsx";
import Modals from "./Modals.jsx";
import AdminPages from "./AdminPages.jsx";
import Implementation from "./Implementation.jsx";
import ClubHelp from "./ClubHelp.jsx";
import { DB_KEY, readState, resetExample } from "../pages/storage.js";
const isPages = import.meta.env?.MODE === "pages";
const assetRoot = import.meta.env?.BASE_URL || "/";
const NAV = {
  student: [
    ["overview", "Обзор"],
    ["opportunities", "Возможности"],
    ["applications", "Мои заявки"],
    ["mentor", "Наставник"],
    ["points", "Баллы"],
    ["help", "Помощь"],
  ],
  mentor: [
    ["overview", "Обзор"],
    ["mentees", "Мои студенты"],
    ["meetings", "Встречи"],
    ["analytics", "Аналитика"],
    ["help", "Помощь"],
  ],
  operator: [
    ["applications", "Очередь заявок"],
    ["help", "Помощь"],
  ],
  admin: [
    ["overview", "Обзор"],
    ["candidates", "Кандидаты"],
    ["members", "Участники"],
    ["opportunities", "Возможности"],
    ["applications", "Заявки"],
    ["points", "Баллы"],
    ["reports", "Отчёты"],
    ["operations", "Контроль"],
    ["implementation", "Внедрение"],
    ["help", "Помощь"],
  ],
};
const roleDetails = {
  student: { icon: GraduationCap, caption: "Вступление, каталог и мои заявки" },
  mentor: { icon: Users, caption: "Подопечные, встречи и рекомендации" },
  operator: { icon: Briefcase, caption: "Приём заявок и оказание услуг" },
  admin: { icon: SlidersHorizontal, caption: "Реестр, каталог и отчётность" },
};

function UniversityBrand() {
  return (
    <a
      className="university-brand"
      href="https://mospolytech.ru/"
      target="_blank"
      rel="noreferrer"
    >
      <img
        src={assetRoot + "club-assets/moscow-polytech.png"}
        alt="Московский Политех"
        width="184"
        height="49"
      />
    </a>
  );
}

function Login({ onLogin, error, busy }) {
  return (
    <div className="login-page" data-theme="light">
      <header className="login-masthead">
        <UniversityBrand />
        <a href="https://e.mospolytech.ru/" target="_blank" rel="noreferrer">
          Личный кабинет <ArrowSquareOut size={17} />
        </a>
      </header>
      <main className="login-layout">
        <div className="login-intro">
          <h1>Клуб лидеров</h1>
          <p>
            Программа Московского Политеха для первокурсников с высокими
            результатами при поступлении.
          </p>
          <img
            className="login-art"
            src={assetRoot + "club-assets/club-portal.webp"}
            alt=""
            width="2041"
            height="770"
          />
        </div>
        <section className="login-form" aria-labelledby="pilot-login-title">
          <h2 id="pilot-login-title">
            {isPages ? "Тестовый вход" : "Вход в пилот"}
          </h2>
          <p>
            {isPages
              ? "Выберите роль. Чтобы увидеть заявку с другой стороны, выйдите и смените роль в этой же вкладке."
              : "Выберите роль. Кабинеты связаны между собой и используют демонстрационные данные."}
          </p>
          <div className="role-grid">
            {Object.entries(roles).map(([key, title]) => {
              const { icon: RoleIcon, caption } = roleDetails[key];
              return (
                <button key={key} disabled={busy} onClick={() => onLogin(key)}>
                  <RoleIcon size={24} aria-hidden="true" />
                  <span>
                    <strong>{title}</strong>
                    <small>{caption}</small>
                  </span>
                  <ArrowRight size={19} aria-hidden="true" />
                </button>
              );
            })}
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="login-note">
            <LockKey size={19} />
            <p>
              {isPages
                ? "Изменения остаются в этой вкладке. Используйте только вымышленные данные."
                : "В университетском личном кабинете доступ будет определяться вашей единой учётной записью."}
            </p>
          </div>
          {isPages && (error || readState(DB_KEY)) && (
            <button
              type="button"
              className="demo-reset"
              disabled={busy}
              onClick={resetExample}
            >
              Начать демонстрацию заново
            </button>
          )}
        </section>
      </main>
      <footer className="login-footer">
        <span>Московский политехнический университет</span>
        <a
          href={assetRoot + "club-assets/credits.html"}
          target="_blank"
          rel="noreferrer"
        >
          Об иллюстрации
        </a>
      </footer>
    </div>
  );
}

function MeetingOutcome({ meeting }) {
  if (!meeting.outcome && !meeting.nextStep) return null;
  return (
    <dl className="meeting-outcome">
      {meeting.outcome && (
        <>
          <dt>Итог встречи</dt>
          <dd>{meeting.outcome}</dd>
        </>
      )}
      {meeting.nextStep && (
        <>
          <dt>Следующий шаг</dt>
          <dd>{meeting.nextStep}</dd>
        </>
      )}
    </dl>
  );
}
export function ClubApp({
  data,
  refresh,
  notify,
  busy,
  setBusy,
  onLogout,
  embedded = false,
}) {
  const role = data.user.role,
    me = data.people.find((p) => p.id === data.user.id);
  const [tab, setTab] = useState(NAV[role][0][0]),
    [search, setSearch] = useState(""),
    [category, setCategory] = useState(""),
    [faculty, setFaculty] = useState(""),
    [status, setStatus] = useState(""),
    [selected, setSelected] = useState([]),
    [modal, setModal] = useState(null),
    [personId, setPersonId] = useState(data.people[0]?.id || ""),
    [light, setLight] = useState(localStorage.getItem("club-theme") !== "dark");
  const person = data.people.find((p) => p.id === personId) || data.people[0];
  const activeApplications = data.applications.filter(live);
  const unread = (data.notifications || []).filter((n) => !n.read).length;
  const lastFocusRefresh = useRef(0);
  useEffect(() => {
    function onReturn() {
      if (document.visibilityState !== "visible" || busy || modal) return;
      const current = Date.now();
      if (current - lastFocusRefresh.current < 1200) return;
      lastFocusRefresh.current = current;
      refresh().catch((e) => {
        if (e.status !== 401 && e.status !== 403)
          notify(
            "Не удалось обновить данные. Повторите обновление вручную.",
            true,
          );
      });
    }
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [busy, modal, refresh, notify]);
  const [meetingClock, setMeetingClock] = useState(Date.now);
  useEffect(() => {
    if (tab !== "meetings") return;
    let timer;
    function updateClock() {
      const current = Date.now();
      setMeetingClock(current);
      const next = Math.min(
        ...data.meetings
          .filter((m) => m.status === "SCHEDULED")
          .map((m) => Date.parse(m.date))
          .filter((value) => value > current),
      );
      if (Number.isFinite(next))
        timer = setTimeout(
          updateClock,
          Math.min(next - current + 20, 2147483647),
        );
    }
    updateClock();
    return () => clearTimeout(timer);
  }, [tab, data.meetings]);
  useEffect(() => {
    if (!embedded)
      document.documentElement.dataset.theme = light ? "light" : "dark";
    localStorage.setItem("club-theme", light ? "light" : "dark");
  }, [light, embedded]);
  useEffect(() => {
    const cb = () => {
      const t = new URLSearchParams(location.hash.split("?")[1] || "").get(
        "tab",
      );
      setTab(NAV[role].some((x) => x[0] === t) ? t : NAV[role][0][0]);
    };
    window.addEventListener("hashchange", cb);
    cb();
    return () => window.removeEventListener("hashchange", cb);
  }, [role]);
  function go(t) {
    setSearch("");
    setCategory("");
    setFaculty("");
    setStatus("");
    setSelected([]);
    location.hash = "/high-score-club?tab=" + t;
    setTab(t);
    window.scrollTo({ top: 0 });
  }
  async function act(action, body, success = "Изменения сохранены") {
    setBusy(true);
    try {
      const result = await execute(action, body);
      try {
        await refresh();
      } catch {
        notify(
          "Изменение сохранено, но данные не обновились. Нажмите «Обновить данные».",
          true,
        );
        return result;
      }
      notify(success);
      return result;
    } catch (e) {
      notify(e.message, true);
      return null;
    } finally {
      setBusy(false);
    }
  }
  const openCard = (o) =>
    setModal({ type: role === "admin" ? "editor" : "opportunity", o });
  const opportunities = data.opportunities.filter(
    (o) =>
      (!category || o.category === category) &&
      (!search ||
        (o.title + " " + o.description)
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const apps = data.applications.filter(
    (a) =>
      (!status || a.status === status) &&
      (!search ||
        (
          a.title +
          " " +
          (data.people.find((p) => p.id === a.person)?.name || "")
        )
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const cards = (list = data.opportunities) =>
    list.map((o) => (
      <Card
        key={o.id}
        o={o}
        categories={data.categories}
        onOpen={openCard}
        admin={role === "admin"}
      />
    ));
  function ApplicationList() {
    return (
      <>
        <div className="filters">
          <label className="search">
            <MagnifyingGlass size={20} />
            <input
              aria-label="Поиск заявки"
              placeholder="Поиск по заявкам"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select
            aria-label="Статус заявки"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">Все статусы</option>
            {[
              "SUBMITTED",
              "ACCEPTED",
              "SCHEDULED",
              "COMPLETED",
              "CANCELLED",
              "REJECTED",
              "NO_SHOW",
            ].map((s) => (
              <option key={s} value={s}>
                {s === "SUBMITTED"
                  ? "На рассмотрении"
                  : s === "ACCEPTED"
                    ? "Принята"
                    : s === "SCHEDULED"
                      ? "Назначена"
                      : s === "COMPLETED"
                        ? "Завершена"
                        : s === "CANCELLED"
                          ? "Отменена"
                          : s === "REJECTED"
                            ? "Отклонена"
                            : "Неявка"}
              </option>
            ))}
          </select>
        </div>
        {!apps.length ? (
          <Empty
            title={
              search || status
                ? "Заявки по фильтру не найдены"
                : "Заявок пока нет"
            }
            text={
              search || status
                ? "Измените запрос или выберите другой статус."
                : role === "student"
                  ? "Выберите возможность в каталоге — заявка появится здесь."
                  : "Новые заявки из ваших подразделений появятся в этой очереди."
            }
          />
        ) : (
          <div className="application-list">
            {apps.map((a) => (
              <button
                className="application-row"
                key={a.id}
                onClick={() => setModal({ type: "application", a })}
              >
                <Icon category={a.category} />
                <span className="grow">
                  <strong>{a.title}</strong>
                  {a.changeStatus === "OPEN" && (
                    <span className="change-request">
                      {a.changeKind === "CANCEL"
                        ? "Запрос отмены"
                        : "Запрос переноса"}
                    </span>
                  )}
                  <small>
                    {role === "student"
                      ? `Создана ${date(a.created)}`
                      : data.people.find((p) => p.id === a.person)?.name}
                    <span className="block">
                      {a.slot ? date(a.slot) : "Время пока не назначено"}
                    </span>
                  </small>
                </span>
                <span className="application-cost">
                  {fmt(a.cost)}
                  <small>баллов направления</small>
                </span>
                <Badge value={a.status} />
              </button>
            ))}
          </div>
        )}
      </>
    );
  }
  return (
    <div className="app-shell" data-theme={light ? "light" : "dark"}>
      {!embedded && (
        <aside className="sidebar">
          <UniversityBrand />
          <p className="side-label">Личный кабинет</p>
          <nav aria-label="Оболочка личного кабинета">
            <button
              onClick={() => go(NAV[role][0][0])}
              className={tab === NAV[role][0][0] ? "shell-active" : undefined}
            >
              <House size={20} /> Главная
            </button>
            <button onClick={() => setModal({ type: "settings" })}>
              <SlidersHorizontal size={21} /> Настройки
            </button>
            <button onClick={() => setModal({ type: "sections" })}>
              <SquaresFour size={21} /> Все разделы
            </button>
          </nav>
          <div className="sidebar-bottom">
            <div className="profile">
              <span className="avatar" aria-hidden="true">
                {data.user.name
                  ?.split(" ")
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join("")}
              </span>
              <span>
                <strong>{data.user.name}</strong>
                <small>{roles[role]}</small>
              </span>
            </div>
            <button onClick={() => setLight(!light)}>
              {light ? <Moon size={21} /> : <Sun size={21} />}{" "}
              {light ? "Тёмная тема" : "Светлая тема"}
            </button>
            <button disabled={busy} onClick={onLogout}>
              <SignOut size={21} /> Выйти
            </button>
          </div>
        </aside>
      )}
      <main className={embedded ? "main embedded" : "main"}>
        {embedded && (
          <div className="club-toolbar">
            <button
              className="text-button"
              disabled={busy}
              onClick={() => refresh().catch((e) => notify(e.message, true))}
            >
              <ArrowsClockwise size={18} />
              Обновить данные
            </button>
          </div>
        )}

        {!embedded && (
          <div className="topline">
            <span className="topline-crumb">
              Личный кабинет <span className="crumb">/ Клуб лидеров</span>
            </span>
            <UniversityBrand />
            <div>
              {data.integration.identity === "DEMO" && (
                <span className="demo-label">Демонстрационные данные</span>
              )}
              <button
                aria-label="Обновить данные"
                className="icon-button"
                disabled={busy}
                onClick={() => refresh().catch((e) => notify(e.message, true))}
              >
                <ArrowsClockwise size={19} />
              </button>
            </div>
          </div>
        )}
        <header className="club-heading">
          <h1>Клуб лидеров</h1>
          {role === "student" && (
            <button
              className="inbox-button"
              onClick={() => setModal({ type: "notifications" })}
            >
              <Bell size={20} aria-hidden="true" />
              <span>Уведомления Клуба</span>
              {unread > 0 && (
                <strong aria-label={`Новых сообщений: ${unread}`}>
                  {unread}
                </strong>
              )}
            </button>
          )}
        </header>
        <nav className="tabs" aria-label="Разделы Клуба">
          {NAV[role].map(([k, v]) => (
            <button
              aria-current={tab === k ? "page" : undefined}
              className={tab === k ? "active" : ""}
              key={k}
              onClick={() => go(k)}
            >
              {v}
            </button>
          ))}
        </nav>
        <div className="content" aria-busy={busy}>
          {tab === "overview" && role === "student" && (
            <>
              {me?.status === "OFFERED" && (
                <section className="welcome panel">
                  <div className="grow">
                    <h2>Ваше приглашение в клуб</h2>
                    <p>
                      После вступления вы сможете записываться на консультации,
                      выбирать программы ДПО и планировать встречи с
                      наставником.
                    </p>
                  </div>
                  <div className="button-row">
                    <button
                      disabled={busy}
                      className="primary"
                      onClick={() => setModal({ type: "join" })}
                    >
                      Вступить в Клуб{" "}
                      <ArrowRight size={18} aria-hidden="true" />
                    </button>
                    <button
                      disabled={busy}
                      className="text-button"
                      onClick={() => setModal({ type: "decline" })}
                    >
                      Отказаться
                    </button>
                  </div>
                </section>
              )}
              {me?.status === "ACTIVE" && (
                <section className="active-summary panel">
                  <div>
                    <span className="welcome-caption">
                      <CheckCircle size={19} /> Участие подтверждено
                    </span>
                    <h2>
                      {activeApplications[0]?.title ||
                        (data.applications.length
                          ? "Запись на следующую возможность"
                          : "Выберите первую возможность")}
                    </h2>
                    <p>
                      {activeApplications[0]
                        ? activeApplications[0].slot
                          ? "Назначено на " +
                            date(activeApplications[0].slot) +
                            " МСК."
                          : "В карточке заявки можно проверить статус и договорённости с подразделением."
                        : "В каталоге указаны условия, свободные места и стоимость в баллах направления."}
                    </p>
                    <button
                      className="primary"
                      onClick={() =>
                        activeApplications[0]
                          ? setModal({
                              type: "application",
                              a: activeApplications[0],
                            })
                          : go("opportunities")
                      }
                    >
                      {activeApplications[0]
                        ? "Открыть заявку"
                        : "Открыть возможности"}{" "}
                      <ArrowRight size={18} aria-hidden="true" />
                    </button>
                  </div>
                </section>
              )}
              {me && !["ACTIVE", "OFFERED"].includes(me.status) && (
                <section className="panel">
                  <h2>
                    <Badge value={me.status} />
                  </h2>
                  <p>
                    Доступ к новым заявкам определяется статусом участия.
                    Обратитесь к администратору Клуба.
                  </p>
                </section>
              )}
              <div className="stats-grid">
                <Stat
                  icon={Trophy}
                  label="Доступные лимиты"
                  value={fmt(me?.balances.reduce((n, b) => n + b.available, 0))}
                  caption={
                    me?.status === "OFFERED"
                      ? "Откроются после вступления"
                      : "По пяти направлениям"
                  }
                  onClick={() => go("points")}
                />
                <Stat
                  icon={Users}
                  label="Наставник"
                  value={me?.mentor ? "Назначен" : "Не назначен"}
                  caption="Встречи и рекомендации"
                  onClick={() => go("mentor")}
                />
                <Stat
                  icon={Briefcase}
                  label="Возможности"
                  value={data.opportunities.length}
                  caption="В каталоге клуба"
                  onClick={() => go("opportunities")}
                />
                <Stat
                  icon={Files}
                  label="Активные заявки"
                  value={data.applications.filter(live).length}
                  caption="На рассмотрении и назначены"
                  onClick={() => go("applications")}
                />
              </div>
              <div className="section-title">
                <h2>Каталог возможностей</h2>
                <button
                  className="text-button"
                  onClick={() => go("opportunities")}
                >
                  Весь каталог <ArrowRight size={17} aria-hidden="true" />
                </button>
              </div>
              <div className="opportunity-grid">
                {cards(data.opportunities.slice(0, 3))}
              </div>
              <div className="bottom-grid">
                <section className="panel">
                  <h3>Последняя активность</h3>
                  {data.ledger.slice(0, 3).map((l) => (
                    <div className="timeline-item" key={l.id}>
                      <Icon category={l.category} size={20} />
                      <div>
                        <strong>
                          {l.type === "INITIAL"
                            ? "Открыт лимит направления"
                            : l.type === "RESERVE"
                              ? "Баллы зарезервированы"
                              : l.type === "DEBIT"
                                ? "Услуга оказана"
                                : "Обновление баллов"}
                        </strong>
                        <p>
                          {data.categories[l.category]?.title} ·{" "}
                          {date(l.created)}
                        </p>
                      </div>
                    </div>
                  ))}
                  {!data.ledger.length && (
                    <p className="muted">
                      После вступления здесь появятся ваши лимиты и операции.
                    </p>
                  )}
                </section>
                <section className="panel about">
                  <h3>Как учитываются баллы</h3>
                  <p>
                    Для каждого направления действует свой лимит. При подаче
                    заявки баллы резервируются, после оказания услуги происходит
                    списание.
                  </p>
                  <a
                    href="https://mospolytech.ru/postupayushchim/toptalentclub/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    О Клубе на сайте Политеха <ArrowSquareOut size={15} />
                  </a>
                </section>
              </div>
            </>
          )}
          {tab === "overview" && role === "admin" && (
            <>
              <div className="section-title">
                <div>
                  <h2>Сводка по клубу</h2>
                  <p className="muted">
                    Участники, заявки и вопросы, требующие решения.
                  </p>
                </div>
                {data.demo && (
                  <button
                    className="secondary"
                    onClick={() => go("operations")}
                  >
                    {data.demo.empty
                      ? "Восстановить тестовые данные"
                      : "Управление тестовыми данными"}
                  </button>
                )}
              </div>
              <div className="stats-grid">
                <Stat
                  icon={Users}
                  label="Активные участники"
                  value={
                    data.people.filter((p) => p.status === "ACTIVE").length
                  }
                  caption="Реестр и назначения"
                  onClick={() => go("members")}
                />
                <Stat
                  icon={Files}
                  label="Заявки в работе"
                  value={data.applications.filter(live).length}
                  caption="Очередь подразделений"
                  onClick={() => go("applications")}
                />
                <Stat
                  icon={Briefcase}
                  label="Опубликовано возможностей"
                  value={
                    data.opportunities.filter((o) => o.status === "PUBLISHED")
                      .length
                  }
                  caption="Каталог и квоты"
                  onClick={() => go("opportunities")}
                />
                <Stat
                  icon={ShieldCheck}
                  label="Операций в журнале"
                  value={data.ledger.length}
                  caption="Баллы и сверка"
                  onClick={() => go("operations")}
                />
              </div>
              <div className="bottom-grid">
                <section className="panel">
                  <h3>Требует внимания</h3>
                  <button
                    className="attention-row"
                    onClick={() => {
                      go("candidates");
                      setStatus("READY_TO_OFFER");
                    }}
                  >
                    <span>Готовы к приглашению</span>
                    <strong>
                      {
                        data.people.filter(
                          (p) => p.status === "ELIGIBLE" && eligible(p),
                        ).length
                      }
                    </strong>
                  </button>
                  <button
                    className="attention-row"
                    onClick={() => {
                      go("members");
                      setStatus("ACTIVE_NO_MENTOR");
                    }}
                  >
                    <span>Активные без наставника</span>
                    <strong>
                      {
                        data.people.filter(
                          (p) => p.status === "ACTIVE" && !p.mentor,
                        ).length
                      }
                    </strong>
                  </button>
                  <button
                    className="attention-row"
                    onClick={() => go("operations")}
                  >
                    <span>Ожидает синхронизации</span>
                    <strong>{data.integration.pending || 0}</strong>
                  </button>
                  <div className="notice">
                    <WarningCircle size={22} />
                    <p>
                      {data.integration.identity === "DEMO"
                        ? "В демонстрации применяются критерии и лимиты проекта приказа v2."
                        : "Основание работы клуба: " + data.policy}
                    </p>
                  </div>
                </section>
                <section className="panel">
                  <h3>Подготовка к запуску</h3>
                  <p>
                    Согласуйте правила, мощность подразделений, бюджет и
                    контракт идентификации.
                  </p>
                  <p className="muted">
                    Встроенный калькулятор показывает потребность в наставниках
                    и годовые расходы при выбранных допущениях.
                  </p>
                  <button
                    className="secondary"
                    onClick={() => go("implementation")}
                  >
                    План и экономика внедрения
                  </button>
                </section>
              </div>
              <div className="section-title">
                <h2>Каталог возможностей</h2>
                <button
                  className="text-button"
                  onClick={() => go("opportunities")}
                >
                  Управлять каталогом
                </button>
              </div>
              <div className="opportunity-grid">
                {cards(data.opportunities.slice(0, 3))}
              </div>
            </>
          )}
          {tab === "overview" && role === "mentor" && (
            <>
              <div className="section-title">
                <div>
                  <h2>Рабочее место наставника</h2>
                  <p className="muted">
                    Участники, встречи и договорённости в одном месте
                  </p>
                </div>
              </div>
              <div className="stats-grid">
                <Stat
                  icon={Users}
                  label="Назначено студентов"
                  value={data.people.length}
                  caption="Только ваши подопечные"
                  onClick={() => go("mentees")}
                />
                <Stat
                  icon={CalendarBlank}
                  label="Запланировано встреч"
                  value={
                    data.meetings.filter((m) => m.status === "SCHEDULED").length
                  }
                  caption="Согласуйте время"
                  onClick={() => go("meetings")}
                />
                <Stat
                  icon={CheckCircle}
                  label="Проведено встреч"
                  value={
                    data.meetings.filter((m) => m.status === "COMPLETED").length
                  }
                  caption="За весь период"
                  onClick={() => go("analytics")}
                />
                <Stat
                  icon={Notebook}
                  label="Рекомендации студентам"
                  value={
                    data.comments.filter(
                      (c) => c.visibility === "STUDENT_VISIBLE",
                    ).length
                  }
                  caption="Зафиксированные шаги"
                  onClick={() => go("mentees")}
                />
              </div>
              <h2>Мои студенты</h2>
              <div className="people-grid">
                {data.people.map((p) => (
                  <button
                    className="panel person-tile"
                    key={p.id}
                    onClick={() => {
                      setPersonId(p.id);
                      go("mentees");
                    }}
                  >
                    <span className="avatar">{p.name[0]}</span>
                    <h3>{p.name}</h3>
                    <p>
                      {p.faculty} · {p.grp}
                    </p>
                    <Badge value={p.status} />
                    <span className="text-link">
                      Открыть карту сопровождения
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === "opportunities" && (
            <>
              <div className="section-title">
                <div>
                  <h2>
                    {role === "admin"
                      ? "Управление возможностями"
                      : "Каталог возможностей"}
                  </h2>
                  <p className="muted">
                    {role === "admin"
                      ? "Настройте условия, стоимость и количество мест."
                      : "Выберите направление и ознакомьтесь с условиями записи."}
                  </p>
                </div>
                {role === "admin" && (
                  <button
                    className="primary"
                    disabled={data.demo?.empty}
                    onClick={() => setModal({ type: "editor", o: null })}
                  >
                    <Plus size={18} /> Создать
                  </button>
                )}
              </div>
              <div className="filters">
                <label className="search">
                  <MagnifyingGlass size={20} />
                  <input
                    aria-label="Поиск возможности"
                    placeholder="Найти возможность"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Направление"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">Все направления</option>
                  {Object.entries(data.categories).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="opportunity-grid">{cards(opportunities)}</div>
              {!opportunities.length && (
                <Empty
                  title="Ничего не найдено"
                  text="Измените запрос или направление."
                />
              )}
            </>
          )}
          {tab === "applications" && (
            <>
              <div className="section-title">
                <div>
                  <h2>
                    {role === "student" ? "Мои заявки" : "Очередь заявок"}
                  </h2>
                  <p className="muted">
                    {role === "operator"
                      ? "Заявки по направлениям, закреплённым за вами."
                      : "История, условия и результат каждой услуги."}
                  </p>
                </div>
              </div>
              {ApplicationList()}
            </>
          )}
          {tab === "points" && (
            <>
              <div className="section-title">
                <div>
                  <h2>Баллы и лимиты</h2>
                  <p className="muted">
                    Пять направлений. Остатки между ними не переносятся.
                  </p>
                </div>
                {role === "admin" && (
                  <button
                    className="primary"
                    disabled={!person}
                    onClick={() => setModal({ type: "adjust" })}
                  >
                    Корректировка
                  </button>
                )}
              </div>
              {role === "admin" && (
                <select
                  aria-label="Участник для журнала"
                  value={person?.id || ""}
                  onChange={(e) => setPersonId(e.target.value)}
                >
                  {data.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <Balances person={me || person} />
              <section className="panel">
                <h3>История операций</h3>
                <Ledger data={data} person={me || person} />
              </section>
              <p className="muted">
                Заработок дополнительных баллов выключен до отдельного решения и
                согласования экономики.
              </p>
            </>
          )}
          {tab === "mentor" && (
            <section className="panel">
              <h2>Мой наставник</h2>
              {me?.mentor ? (
                <>
                  <div className="person-heading">
                    <span className="avatar big">
                      <Users size={38} />
                    </span>
                    <div>
                      <h3>
                        {data.staff.find((s) => s.id === me.mentor)?.name ||
                          "Наставник"}
                      </h3>
                    </div>
                  </div>
                  <h3>Встречи</h3>
                  {!data.meetings.length && <p>Встречи пока не назначены.</p>}
                  {data.meetings.map((m) => (
                    <div className="timeline-item" key={m.id}>
                      <CalendarBlank size={24} />
                      <div>
                        <strong>{m.topic}</strong>
                        <p>
                          {date(m.date)} · <Badge value={m.status} />
                        </p>
                        <MeetingOutcome meeting={m} />
                      </div>
                    </div>
                  ))}
                  <h3>Рекомендации</h3>
                  {!data.comments.length && <p>Рекомендаций пока нет.</p>}
                  {data.comments.map((c) => (
                    <article className="comment" key={c.id}>
                      <p>{c.text}</p>
                      <small>{date(c.created)}</small>
                    </article>
                  ))}
                </>
              ) : (
                <Empty
                  title="Наставник пока не назначен"
                  text="После назначения здесь появятся имя наставника и встречи."
                />
              )}
            </section>
          )}
          {tab === "mentees" && (
            <>
              <div className="section-title">
                <h2>Карта сопровождения</h2>
                <select
                  aria-label="Выбрать студента"
                  value={person?.id || ""}
                  onChange={(e) => setPersonId(e.target.value)}
                >
                  {data.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              {person ? (
                <>
                  <section className="panel">
                    <div className="person-heading">
                      <span className="avatar big">{person.name[0]}</span>
                      <div>
                        <h2>{person.name}</h2>
                        <p>
                          {person.faculty} · {person.grp}
                        </p>
                        <Badge value={person.status} />
                      </div>
                    </div>
                    <div className="button-row">
                      <button
                        className="primary"
                        disabled={busy || !person}
                        title={
                          person
                            ? undefined
                            : "Сначала координатор должен назначить вам студента"
                        }
                        onClick={() => setModal({ type: "meeting", p: person })}
                      >
                        <Plus size={18} /> Назначить встречу
                      </button>
                      <button
                        className="secondary"
                        onClick={() => setModal({ type: "comment", p: person })}
                      >
                        Добавить комментарий
                      </button>
                    </div>
                    <h3>Договорённости и рекомендации</h3>
                    {data.comments
                      .filter((c) => c.person === person.id)
                      .map((c) => (
                        <article className="comment" key={c.id}>
                          <span
                            className={
                              "comment-label " +
                              (c.visibility === "INTERNAL" ? "internal" : "")
                            }
                          >
                            {c.visibility === "INTERNAL"
                              ? "Служебный — студент не видит"
                              : "Комментарий студенту"}
                          </span>
                          <p>{c.text}</p>
                          <small>
                            {date(c.created)} · {c.actor}
                          </small>
                          {(c.actor === data.user.id || role === "admin") && (
                            <div className="button-row">
                              <button
                                className="text-button"
                                onClick={() =>
                                  setModal({ type: "edit-comment", c })
                                }
                              >
                                Редактировать
                              </button>
                              <button
                                className="text-button"
                                onClick={() =>
                                  setModal({ type: "delete-comment", c })
                                }
                              >
                                Удалить
                              </button>
                            </div>
                          )}
                        </article>
                      ))}
                  </section>
                  <Balances person={person} />
                </>
              ) : (
                <Empty />
              )}
            </>
          )}
          {tab === "meetings" && (
            <>
              <div className="section-title">
                <h2>Встречи с участниками</h2>
                <button
                  className="primary"
                  disabled={busy || !person}
                  title={
                    person
                      ? undefined
                      : "Координатор должен сначала назначить вам студента"
                  }
                  onClick={() => setModal({ type: "meeting", p: person })}
                >
                  <Plus size={18} /> Запланировать
                </button>
              </div>
              {data.meetings.length ? (
                <div className="application-list">
                  {data.meetings.map((m) => (
                    <div className="application-row" key={m.id}>
                      <CalendarBlank size={26} />
                      <div className="grow">
                        <strong>{m.topic}</strong>
                        <p>
                          {data.people.find((p) => p.id === m.person)?.name} ·{" "}
                          {date(m.date)}
                        </p>
                        <MeetingOutcome meeting={m} />
                      </div>
                      <Badge value={m.status} />
                      {m.status === "SCHEDULED" && (
                        <button
                          className="secondary"
                          onClick={() => setModal({ type: "reschedule", m })}
                        >
                          Перенести
                        </button>
                      )}
                      {m.status === "SCHEDULED" && (
                        <button
                          className="secondary"
                          disabled={busy || Date.parse(m.date) > meetingClock}
                          title={
                            Date.parse(m.date) > meetingClock
                              ? "Итоги можно внести после начала встречи"
                              : "Записать итоги и следующий шаг"
                          }
                          onClick={() =>
                            setModal({ type: "complete-meeting", m })
                          }
                        >
                          Проведена
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <Empty
                  title="Встреч пока нет"
                  text="Назначьте первую встречу с участником."
                />
              )}
            </>
          )}
          {tab === "analytics" && (
            <section className="panel">
              <h2>Качество сопровождения</h2>
              <p className="muted">
                События пилота. Эти показатели не являются персональным
                рейтингом.
              </p>
              <Table
                heads={[
                  "Участник",
                  "Назначено встреч",
                  "Проведено",
                  "Есть рекомендации",
                ]}
              >
                {data.people.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>
                      {data.meetings.filter((m) => m.person === p.id).length}
                    </td>
                    <td>
                      {
                        data.meetings.filter(
                          (m) => m.person === p.id && m.status === "COMPLETED",
                        ).length
                      }
                    </td>
                    <td>
                      {data.comments.some(
                        (c) =>
                          c.person === p.id &&
                          c.visibility === "STUDENT_VISIBLE",
                      )
                        ? "Да"
                        : "Пока нет"}
                    </td>
                  </tr>
                ))}
              </Table>
              <p className="muted">
                Время ответа и результаты траекторий не рассчитываются:
                подтверждённый канал сообщений и определения результатов пока не
                подключены.
              </p>
            </section>
          )}
          {role === "admin" &&
            ["candidates", "members", "reports", "operations"].includes(
              tab,
            ) && (
              <AdminPages
                {...{
                  tab,
                  data,
                  act,
                  busy,
                  setModal,
                  person,
                  setPersonId,
                  selected,
                  setSelected,
                  search,
                  setSearch,
                  faculty,
                  setFaculty,
                  status,
                  setStatus,
                  notify,
                  refresh,
                }}
              />
            )}
          {tab === "implementation" && <Implementation />}
          {tab === "help" && <ClubHelp role={role} go={go} />}
        </div>
        <footer className="page-footer">
          <span>Клуб лидеров Московского Политеха</span>
          <span>Время московское</span>
        </footer>
      </main>
      {!embedded && (
        <nav className="mobile-shell" aria-label="Навигация ЛК">
          <button onClick={() => go(NAV[role][0][0])}>
            <House size={22} />
            Главная
          </button>
          <button onClick={() => setModal({ type: "sections" })}>
            <SquaresFour size={22} />
            Все разделы
          </button>
          <button onClick={() => setModal({ type: "settings" })}>
            <SlidersHorizontal size={22} />
            Настройки
          </button>
          <button disabled={busy} onClick={onLogout}>
            <SignOut size={22} />
            Выйти
          </button>
        </nav>
      )}
      <Modals
        {...{
          modal,
          setModal,
          data,
          act,
          busy,
          go,
          light,
          setLight,
          selected,
          setSelected,
          person,
        }}
        navs={NAV[role]}
        close={() => setModal(null)}
      />
    </div>
  );
}
export default function App() {
  const [authMode, setAuthMode] = useState(null);
  useEffect(() => {
    api("/auth/config")
      .then((v) => {
        setAuthMode(v.mode);
        if (v.hasSession !== false) return restore();
      })
      .catch(() => setAuthMode("unavailable"));
  }, []);
  const [session, setSession] = useState(null),
    [data, setData] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [toast, setToast] = useState(null);
  const timer = useRef();
  const sessionVersion = useRef(0);
  const currentUser = useRef(null);
  const readSequence = useRef(0);
  function notify(message, isError = false) {
    clearTimeout(timer.current);
    setToast({ message, isError });
    timer.current = setTimeout(() => setToast(null), 7000);
  }
  function clearSession(reason = "") {
    sessionVersion.current++;
    currentUser.current = null;
    clearTimeout(timer.current);
    setToast(null);
    setCsrf("");
    setSession(null);
    setData(null);
    setError(reason);
  }
  async function refresh() {
    const version = sessionVersion.current;
    const sequence = ++readSequence.current;
    try {
      const next = await api("/snapshot");
      if (
        version !== sessionVersion.current ||
        sequence !== readSequence.current
      )
        return;
      if (currentUser.current && next.user.id !== currentUser.current) {
        throw Object.assign(
          Error("Учётная запись была изменена в другой вкладке."),
          { status: 401 },
        );
      }
      setData(next);
    } catch (e) {
      if (
        version === sessionVersion.current &&
        sequence === readSequence.current &&
        (e.status === 401 || e.status === 403)
      )
        clearSession("Сеанс завершён. Войдите снова.");
      throw e;
    }
  }
  async function restore() {
    const version = sessionVersion.current;
    try {
      const s = await api("/session");
      if (version !== sessionVersion.current) return;
      currentUser.current = s.user.id;
      setCsrf(s.csrf);
      setSession(s);
      await refresh();
    } catch {}
  }
  useEffect(() => {
    return () => clearTimeout(timer.current);
  }, []);
  async function login(role) {
    const version = ++sessionVersion.current;
    setBusy(true);
    setError("");
    try {
      const s = await api("/demo/login", {
        method: "POST",
        body: JSON.stringify({ role }),
      });
      if (version !== sessionVersion.current) return;
      currentUser.current = s.user.id;
      setCsrf(s.csrf);
      setSession(s);
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await api("/logout", { method: "POST", body: "{}" });
      clearSession();
      location.hash = "";
    } catch (e) {
      if (e.status === 401) {
        clearSession();
        location.hash = "";
      } else notify(e.message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {session && data ? (
        <ClubApp
          key={data.user.id}
          {...{ data, refresh, notify, busy, setBusy }}
          onLogout={logout}
        />
      ) : authMode === "demo" ? (
        <Login onLogin={login} error={error} busy={busy} />
      ) : (
        <main className="identity-gate">
          <ShieldCheck size={44} />
          <h1>Клуб лидеров</h1>
          <p>
            {authMode === "unavailable"
              ? "Сервис временно недоступен. Повторите попытку позже."
              : authMode
                ? "Для работы с Клубом войдите в действующий личный кабинет Московского Политеха."
                : "Загружаем настройки входа…"}
          </p>
          {authMode === "production" && (
            <a className="primary" href="https://e.mospolytech.ru/">
              Войти через ЛК Политеха
            </a>
          )}
        </main>
      )}
      <div className="toast-region" aria-live="polite">
        {toast && (
          <div
            role={toast.isError ? "alert" : "status"}
            className={"toast " + (toast.isError ? "toast-error" : "")}
          >
            <span>
              {toast.isError ? (
                <WarningCircle size={22} />
              ) : (
                <CheckCircle size={22} />
              )}
            </span>
            {toast.message}
            <button
              className="icon-button"
              aria-label="Скрыть сообщение"
              onClick={() => setToast(null)}
            >
              <X size={18} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
