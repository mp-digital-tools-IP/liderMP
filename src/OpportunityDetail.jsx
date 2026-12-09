import React from "react";
import { ArrowUpRight, Info } from "@phosphor-icons/react";
import { Badge, Field, Icon, date, fmt, live } from "./shared.jsx";

function bookingRestriction(offer, student, previous, now) {
  if (student?.status !== "ACTIVE")
    return student?.status === "OFFERED"
      ? "Сначала подтвердите вступление в Клуб на вкладке «Обзор»."
      : "Для записи требуется действующее членство в клубе.";
  if (offer.status !== "PUBLISHED") return "Запись на эту возможность закрыта.";
  if (offer.faculties?.length && !offer.faculties.includes(student.faculty))
    return "Эта возможность открыта для других факультетов.";
  if (offer.availableFrom && Date.parse(offer.availableFrom) > now)
    return "Приём заявок откроется " + date(offer.availableFrom) + " МСК.";
  if (offer.availableTo && Date.parse(offer.availableTo) < now)
    return "Приём заявок завершён.";
  if (offer.remaining <= 0) return "Свободных мест сейчас нет.";
  const counted = previous.filter(
    (a) => !["CANCELLED", "REJECTED", "NO_SHOW"].includes(a.status),
  );
  if (counted.length >= offer.perMemberLimit)
    return "Вы использовали доступное число записей на эту возможность.";
  const balance = student.balances.find((b) => b.category === offer.category);
  if ((balance?.available || 0) < offer.cost)
    return "Недостаточно доступных баллов этого направления.";
  return "";
}

export default function OpportunityDetail({
  id,
  data,
  student,
  busy,
  onApply,
  openApplication,
  openOverview,
}) {
  const offer = data.opportunities.find((item) => item.id === id);
  if (!offer)
    return <p>Эта возможность больше не входит в доступный вам каталог.</p>;
  const previous = data.applications.filter(
    (a) => a.opportunity === id && a.person === student?.id,
  );
  const current = previous.find(live);
  const example =
    data.integration?.identity === "DEMO" ? offer.demoCatalog : null;
  const merchandise = example && offer.category === "merch";
  const now = Date.now();
  const restriction = bookingRestriction(offer, student, previous, now);
  const today = new Date(now).toLocaleDateString("sv-SE", {
    timeZone: "Europe/Moscow",
  });
  return (
    <>
      <Icon category={offer.category} />
      <h2>{offer.title}</h2>
      <p>{offer.description}</p>
      {example && (
        <>
          {example.outcome && <p>{example.outcome}</p>}
          <p>
            <strong>{merchandise ? "Как получить" : "Как записаться"}</strong>
            <br />
            {merchandise
              ? "Укажите желаемый размер и подайте заявку. Оператор согласует с вами время и место выдачи."
              : "Подайте заявку в Клуб. Оператор уточнит условия участия и согласует с вами дату начала курса."}
          </p>
          <a href={example.source} target="_blank" rel="noopener noreferrer">
            {merchandise
              ? "Посмотреть в магазине Политеха"
              : "Программа на сайте Политеха"}{" "}
            <ArrowUpRight size={17} aria-hidden="true" />
          </a>
        </>
      )}
      <div className="summary-box">
        {example && (
          <p>
            <strong>Баллы и места тестовые.</strong>{" "}
            {merchandise
              ? "Для покупки оформите заказ в магазине Политеха."
              : "Для зачисления выберите «Записаться на курс» на сайте Политеха."}
          </p>
        )}
        <div className="split">
          <span>Стоимость</span>
          <strong>{fmt(offer.cost)} баллов</strong>
        </div>
        <div className="split">
          <span>Направление</span>
          <span>{data.categories[offer.category].title}</span>
        </div>
        <div className="split">
          <span>Свободных мест</span>
          <strong>{offer.remaining}</strong>
        </div>
        <p>
          Цена фиксируется при подаче заявки. При отмене резерв возвращается в
          это направление.{" "}
          {offer.noShowPolicy === "DEBIT"
            ? "При неявке баллы списываются."
            : "При неявке баллы возвращаются."}
        </p>
        {offer.cancelHours > 0 && (
          <p>
            Самостоятельная отмена — минимум за {offer.cancelHours} ч до
            назначенного времени. Позднее можно обратиться к оператору из
            карточки заявки.
          </p>
        )}
      </div>
      {(offer.availableFrom || offer.availableTo) && (
        <p>
          Период записи
          {offer.availableFrom ? " с " + date(offer.availableFrom) : ""}
          {offer.availableTo ? " до " + date(offer.availableTo) : ""} МСК.
        </p>
      )}
      {current ? (
        <div className="existing-application">
          <p>
            У вас уже есть заявка на эту возможность.{" "}
            <Badge value={current.status} />
          </p>
          <button className="primary" onClick={() => openApplication(current)}>
            Открыть заявку
          </button>
        </div>
      ) : restriction ? (
        <>
          <div className="notice" role="status">
            <Info size={20} />
            <p>{restriction}</p>
          </div>
          {student?.status === "OFFERED" && (
            <button className="secondary" onClick={openOverview}>
              Посмотреть приглашение
            </button>
          )}
        </>
      ) : (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const fields = Object.fromEntries(
              new FormData(event.currentTarget),
            );
            await onApply({
              ...fields,
              opportunity: offer.id,
              version: offer.version,
            });
          }}
        >
          <Field label="Желаемая дата">
            <input
              type="date"
              name="requested"
              min={today}
              aria-describedby="club-requested-date-note"
            />
          </Field>
          <p className="field-note" id="club-requested-date-note">
            Время подтвердит оператор после рассмотрения заявки.
          </p>
          <Field label="Комментарий оператору">
            <textarea
              name="comment"
              rows="3"
              maxLength="3000"
              placeholder={
                merchandise
                  ? "Например, когда удобно забрать вещь"
                  : example
                    ? "Например, какой навык хотите развить"
                    : "Например, укажите задачу для консультации"
              }
            />
          </Field>
          {offer.questionLabel && (
            <Field label={offer.questionLabel}>
              {merchandise ? (
                <input
                  name="answer"
                  required={!!offer.questionRequired}
                  maxLength="40"
                  pattern=".*\S.*"
                  placeholder="Например, M"
                />
              ) : (
                <textarea
                  name="answer"
                  required={!!offer.questionRequired}
                  maxLength="3000"
                  rows="3"
                />
              )}
            </Field>
          )}
          <button className="primary" disabled={busy}>
            Подать заявку и зарезервировать {fmt(offer.cost)}
          </button>
        </form>
      )}
    </>
  );
}
