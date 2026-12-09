import React, { useEffect, useRef } from "react";
import {
  Trophy,
  GraduationCap,
  Briefcase,
  Users,
  Notebook,
  Compass,
  TShirt,
  ArrowUpRight,
  X,
} from "@phosphor-icons/react";
export const fmt = (n) => new Intl.NumberFormat("ru-RU").format(n || 0);
export const date = (v) =>
  v
    ? new Date(v).toLocaleString("ru-RU", {
        timeZone: "Europe/Moscow",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Не назначено";
export const roles = {
  student: "Студент",
  mentor: "Наставник",
  operator: "Оператор",
  admin: "Администратор",
};
export const states = {
  ELIGIBLE: "Кандидат",
  OFFERED: "Приглашён",
  ACTIVE: "Участник",
  DECLINED: "Отказ",
  SUSPENDED: "Приостановлен",
  EXITED: "Участие завершено",
  SUBMITTED: "На рассмотрении",
  ACCEPTED: "Принята",
  SCHEDULED: "Назначено",
  COMPLETED: "Оказано",
  CANCELLED: "Отменена",
  REJECTED: "Отклонена",
  NO_SHOW: "Неявка",
  DRAFT: "Черновик",
  PUBLISHED: "Опубликована",
  PAUSED: "Приостановлена",
  ARCHIVED: "В архиве",
  NEW: "Новый",
  IN_REVIEW: "На проверке",
  EXPECTED: "Объяснено",
  RESOLVED: "Устранено",
  ESCALATED: "Передано ИТ",
};
export const live = (a) =>
  ["SUBMITTED", "ACCEPTED", "SCHEDULED"].includes(a.status);
export const eligible = (p) =>
  !!p.verified &&
  (p.olympiad || (p.math >= 85 && (p.physics >= 85 || p.informatics >= 85)));
export function Badge({ value }) {
  return (
    <span className={"badge " + value?.toLowerCase()}>
      {states[value] || value}
    </span>
  );
}
export function Icon({ category = "development", size = 26 }) {
  const I =
    {
      development: Compass,
      dpo: GraduationCap,
      career: Briefcase,
      merch: TShirt,
      mentoring: Users,
    }[category] || Trophy;
  return (
    <span className={"icon-box " + category}>
      <I size={size} aria-hidden="true" />
    </span>
  );
}
export function Empty({
  title = "Пока ничего нет",
  text = "Новые записи появятся здесь.",
}) {
  return (
    <div className="empty">
      <Notebook size={36} weight="duotone" />
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
export function Table({ heads, children, label }) {
  return (
    <div
      className="table-wrap"
      tabIndex="0"
      aria-label="Прокручиваемая таблица"
    >
      <table aria-label={label}>
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Modal({ title, children, onClose }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    const previous = d.getRootNode().activeElement;
    d.showModal();
    return () => {
      d.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const bounds = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < bounds.left ||
          e.clientX > bounds.right ||
          e.clientY < bounds.top ||
          e.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button
          className="icon-button"
          aria-label="Закрыть окно"
          onClick={onClose}
        >
          <X size={23} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Stat({ icon: I, label, value, caption, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className="stat" onClick={onClick}>
      <span className="stat-icon">
        <I size={19} aria-hidden="true" />
      </span>
      <span className="stat-copy">
        <small>{label}</small>
        <strong>{value}</strong>
        <span>{caption}</span>
      </span>
    </Tag>
  );
}
export function Balances({ person }) {
  return (
    <div className="balance-grid">
      {person?.balances.map((b) => (
        <article key={b.category} className="panel balance-card">
          <div className="split">
            <Icon category={b.category} />
            <small>из {fmt(b.limit)}</small>
          </div>
          <h3>{b.title}</h3>
          <strong className="balance-number">
            {fmt(b.available)} <small>доступно</small>
          </strong>
          <div
            className="balance-track"
            role="img"
            aria-label={`Доступно ${b.available}, резерв ${b.reserved}, использовано ${b.spent}, лимит ${b.limit}`}
          >
            <span
              className="used"
              style={{ width: (100 * b.spent) / b.limit + "%" }}
            />
            <span
              className="held"
              style={{ width: (100 * b.reserved) / b.limit + "%" }}
            />
          </div>
          <div className="split muted">
            <span>Резерв {fmt(b.reserved)}</span>
            <span>Использовано {fmt(b.spent)}</span>
          </div>
        </article>
      ))}
    </div>
  );
}
export function Card({ o, categories, onOpen, admin }) {
  const windowState =
    o.availableFrom && Date.parse(o.availableFrom) > Date.now()
      ? "Скоро откроется"
      : o.availableTo && Date.parse(o.availableTo) < Date.now()
        ? "Приём завершён"
        : "";
  return (
    <article className="opportunity-card">
      <div className="card-body">
        <div className="card-category">
          <Icon category={o.category} size={20} />
          <span>{categories[o.category]?.title}</span>
        </div>
        {windowState && <span className="window-status">{windowState}</span>}
        <h3>{o.title}</h3>
        <p>{o.description}</p>
        <div className="card-meta">
          <span>
            <Users size={16} />{" "}
            {o.remaining > 0 ? `Свободных мест: ${o.remaining}` : "Мест нет"}
          </span>
          {admin && <span>Версия {o.version}</span>}
        </div>
        <footer>
          <strong>
            {fmt(o.cost)} <small>баллов</small>
          </strong>
          <button className="detail-link" onClick={() => onOpen(o)}>
            {admin ? "Изменить" : "Подробнее"}
            <ArrowUpRight size={17} aria-hidden="true" />
          </button>
        </footer>
        {admin && <Badge value={o.status} />}
      </div>
    </article>
  );
}
export function Ledger({ data, person, category = "" }) {
  const rows = data.ledger.filter(
    (l) => l.person === person?.id && (!category || l.category === category),
  );
  const names = {
    INITIAL: "Стартовый лимит",
    RESERVE: "Резерв",
    DEBIT: "Услуга оказана",
    RELEASE: "Резерв возвращён",
    ADJUSTMENT: "Корректировка",
    EXPIRE: "Аннулирование",
  };
  return !rows.length ? (
    <Empty title="Операций пока нет" />
  ) : (
    <Table
      heads={[
        "Дата",
        "Направление",
        "Операция",
        "Доступно Δ",
        "Резерв Δ",
        "Использовано Δ",
        "Основание",
      ]}
    >
      {rows.map((l) => (
        <tr key={l.id}>
          <td>{date(l.created)}</td>
          <td>{data.categories[l.category]?.title}</td>
          <td>{names[l.type] || l.type}</td>
          <td>{fmt(l.available)}</td>
          <td>{fmt(l.reserved)}</td>
          <td>{fmt(l.spent)}</td>
          <td>{l.reason}</td>
        </tr>
      ))}
    </Table>
  );
}

export { api, execute } from "./api.js";
