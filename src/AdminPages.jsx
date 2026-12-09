import { authorizedFetch } from "./session.js";
import { DemoControls, BitrixPanel, MentorRoster } from "./AdminTools.jsx";
import React, { useEffect, useState } from "react";
import {
  Plus,
  ShieldCheck,
  LockKey,
  Files,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  Field,
  Table,
  Badge,
  Empty,
  Ledger,
  Stat,
  fmt,
  date,
  states,
  eligible,
  api,
} from "./shared.jsx";
export default function AdminPages({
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
}) {
  const [ops, setOps] = useState(null);
  async function load() {
    try {
      setOps(await api("/admin/operations"));
    } catch (e) {
      notify(e.message, true);
    }
  }
  useEffect(() => {
    load();
  }, [tab, data]);
  const membersView = tab === "members";
  const scopeStatuses = membersView
    ? ["ACTIVE", "SUSPENDED", "EXITED"]
    : ["ELIGIBLE", "OFFERED", "DECLINED"];
  const people = data.people.filter(
    (p) =>
      scopeStatuses.includes(p.status) &&
      (!search ||
        (p.name + " " + p.grp).toLowerCase().includes(search.toLowerCase())) &&
      (!faculty || p.faculty === faculty) &&
      (!status ||
        (status === "ACTIVE_NO_MENTOR"
          ? p.status === "ACTIVE" && !p.mentor
          : status === "READY_TO_OFFER"
            ? p.status === "ELIGIBLE" && eligible(p)
            : p.status === status)),
  );
  const faculties = [...new Set(data.people.map((p) => p.faculty))];
  return (
    <>
      {(tab === "candidates" || tab === "members") && (
        <>
          {membersView && <MentorRoster data={data} />}
          <div className="section-title">
            <div>
              <h2>
                {tab === "candidates" ? "Реестр кандидатов" : "Участники Клуба"}
              </h2>
              <p className="muted">
                Математика и физика / информатика ≥ 85 либо олимпиадное
                основание
              </p>
            </div>
          </div>
          <div className="filters">
            <input
              aria-label="Поиск участника"
              placeholder="Имя или группа"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSelected([]);
              }}
            />
            <select
              aria-label="Факультет"
              value={faculty}
              onChange={(e) => {
                setFaculty(e.target.value);
                setSelected([]);
              }}
            >
              <option value="">Все факультеты</option>
              {faculties.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <select
              aria-label="Статус"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setSelected([]);
              }}
            >
              <option value="">Все статусы</option>
              {membersView ? (
                <option value="ACTIVE_NO_MENTOR">
                  Активные без наставника
                </option>
              ) : (
                <option value="READY_TO_OFFER">Готовы к приглашению</option>
              )}
              {scopeStatuses.map((s) => (
                <option key={s} value={s}>
                  {states[s]}
                </option>
              ))}
            </select>
          </div>
          {tab === "candidates" && (
            <div className="bulk-bar">
              <label>
                <input
                  type="checkbox"
                  aria-label="Выбрать всех по фильтру"
                  checked={
                    !!people.length &&
                    people.every((p) => selected.includes(p.id))
                  }
                  onChange={(e) =>
                    setSelected(e.target.checked ? people.map((p) => p.id) : [])
                  }
                />{" "}
                Выбрать по фильтру
              </label>
              <span>Выбрано: {selected.length}</span>
              <button
                className="primary"
                disabled={!selected.length || busy}
                onClick={() => setModal({ type: "bulk" })}
              >
                Открыть вступление
              </button>
            </div>
          )}
          <Table
            label="Реестр студентов"
            heads={[
              ...(tab === "candidates" ? ["Выбор"] : []),
              "Студент",
              "Факультет / группа",
              "Основание",
              "Статус",
              "Наставник",
              "Действия",
            ]}
          >
            {people.map((p) => (
              <tr key={p.id}>
                {tab === "candidates" && (
                  <td>
                    <input
                      aria-label={"Выбрать " + p.name}
                      type="checkbox"
                      checked={selected.includes(p.id)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...selected, p.id]
                            : selected.filter((x) => x !== p.id),
                        )
                      }
                    />
                  </td>
                )}
                <td>
                  <strong>{p.name}</strong>
                  <small className="block">{p.id}</small>
                </td>
                <td>
                  {p.faculty}
                  <small className="block">{p.grp}</small>
                </td>
                <td>
                  {p.olympiad
                    ? "Олимпиада"
                    : `М: ${p.math || "—"} / Ф: ${p.physics || "—"} / И: ${p.informatics || "—"}`}
                  <small className={"block " + (eligible(p) ? "good" : "warn")}>
                    {!p.verified
                      ? "Не верифицирован"
                      : eligible(p)
                        ? "Подтверждено"
                        : "Нет основания 85+"}
                  </small>
                </td>
                <td>
                  <Badge value={p.status} />
                </td>
                <td>
                  {data.staff.find((m) => m.id === p.mentor)?.name ||
                    p.mentor ||
                    "Не назначен"}
                </td>
                <td>
                  <button
                    className="text-button"
                    onClick={() => setModal({ type: "member", p })}
                  >
                    Управление
                  </button>
                </td>
              </tr>
            ))}
          </Table>
          {!people.length && <Empty title="Нет записей по фильтру" />}
        </>
      )}
      {tab === "points" && (
        <>
          <div className="section-title">
            <h2>Журнал баллов</h2>
            <button
              className="primary"
              disabled={!person}
              onClick={() => setModal({ type: "adjust" })}
            >
              <Plus size={18} /> Корректировка
            </button>
          </div>
          <Field label="Участник">
            <select
              value={person?.id || ""}
              onChange={(e) => setPersonId(e.target.value)}
            >
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Ledger data={data} person={person} />
        </>
      )}
      {tab === "reports" && (
        <section className="panel">
          <h2>Выгрузка использования баллов</h2>
          <p>
            Операции с участником, направлением, изменениями доступного остатка
            и резерва, основанием и исполнителем. Служебные комментарии не
            включаются.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData(e.target);
              try {
                const res = await authorizedFetch(
                  "/admin/report?" + new URLSearchParams(fd),
                );
                if (!res.ok) throw Error("Не удалось создать отчёт");
                const blob = await res.blob(),
                  url = URL.createObjectURL(blob),
                  a = document.createElement("a");
                a.href = url;
                a.download = "club-report." + fd.get("format");
                a.click();
                URL.revokeObjectURL(url);
                notify("Отчёт сформирован");
                load();
              } catch (err) {
                notify(err.message, true);
              }
            }}
          >
            <div className="form-grid">
              <Field label="С даты (UTC)">
                <input name="from" type="date" />
              </Field>
              <Field label="По дату (UTC)">
                <input name="to" type="date" />
              </Field>
              <Field label="Направление">
                <select name="category">
                  <option value="">Все направления</option>
                  {Object.entries(data.categories).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Факультет">
                <select name="faculty">
                  <option value="">Все факультеты</option>
                  {faculties.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </Field>
              <Field label="Формат">
                <select name="format">
                  <option value="xlsx">Excel (.xlsx)</option>
                  <option value="csv">CSV</option>
                </select>
              </Field>
            </div>
            <button className="primary" type="submit">
              Сформировать отчёт
            </button>
          </form>
        </section>
      )}
      {tab === "operations" && (
        <>
          <div className="section-title">
            <div>
              <h2>Контроль и интеграции</h2>
              <p className="muted">
                Сверка резервов и лимитов, журнал и очередь CRM
              </p>
            </div>
            <button
              className="primary"
              disabled={busy || data.demo?.empty}
              onClick={async () => {
                const r = await act("reconcile", {}, "Сверка завершена");
                if (r)
                  notify(
                    `Проверено: ${r.checked}. Расхождений: ${r.issues.length}`,
                  );
              }}
            >
              <ShieldCheck size={19} /> Сверить баллы
            </button>
          </div>
          <div className="stats-grid">
            <Stat
              icon={ShieldCheck}
              label="Bitrix24"
              value={ops?.integrations.bitrix ? "Задан" : "Не подключён"}
              caption="Серверный адаптер"
              onClick={() => setModal({ type: "integration" })}
            />
            <Stat
              icon={LockKey}
              label="ЕУЗ"
              value={ops?.integrations.sso ? "Включена" : "Не подключена"}
              caption="Требуется контракт ИТ"
              onClick={() => setModal({ type: "integration" })}
            />
            <Stat
              icon={Files}
              label="Ожидает отправки"
              value={ops?.queueCounts?.PENDING || 0}
              caption="Транзакционный outbox"
              onClick={() => setModal({ type: "integration" })}
            />
            <Stat
              icon={WarningCircle}
              label="Открытые сигналы"
              value={
                ops?.anomalies.filter((a) =>
                  ["NEW", "IN_REVIEW"].includes(a.status),
                ).length || 0
              }
              caption="Результат сверки"
            />
          </div>
          {data.demo && <DemoControls {...{ data, refresh, notify }} />}
          <BitrixPanel data={data} configured={ops?.integrations.bitrix} />
          <section className="panel">
            <h3>Аномалии</h3>
            {ops?.anomalies.length ? (
              <Table
                heads={["Дата", "Участник", "Причина", "Статус", "Действие"]}
              >
                {ops.anomalies.map((a) => (
                  <tr key={a.id}>
                    <td>{date(a.created)}</td>
                    <td>{a.person}</td>
                    <td>{a.reason}</td>
                    <td>
                      <Badge value={a.status} />
                    </td>
                    <td>
                      {["NEW", "IN_REVIEW"].includes(a.status) && (
                        <button
                          className="secondary"
                          onClick={() => setModal({ type: "anomaly", a })}
                        >
                          Разобрать
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <p className="muted">
                Зарегистрированных сигналов нет. Запустите сверку для проверки
                балансов и резервов.
              </p>
            )}
          </section>
          <section className="panel">
            <h3>Журнал действий</h3>
            <Table heads={["Время", "Исполнитель", "Действие", "Объект"]}>
              {ops?.audit.map((a) => (
                <tr key={a.id}>
                  <td>{date(a.created)}</td>
                  <td>{a.actor}</td>
                  <td>{a.action}</td>
                  <td className="mono">{a.entity}</td>
                </tr>
              ))}
            </Table>
          </section>
        </>
      )}
    </>
  );
}
