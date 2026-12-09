import React from "react";
import OpportunityDetail from "./OpportunityDetail.jsx";
import { LockKey, Plus } from "@phosphor-icons/react";
import {
  Modal,
  Field,
  Table,
  Badge,
  Icon,
  fmt,
  date,
  states,
} from "./shared.jsx";
const moscowInput = (value) =>
  value
    ? new Date(value)
        .toLocaleString("sv-SE", { timeZone: "Europe/Moscow" })
        .slice(0, 16)
        .replace(" ", "T")
    : "";
const titles = {
  join: "Вступление в Клуб",
  decline: "Отказ от вступления",
  opportunity: "Возможность",
  application: "Заявка",
  editor: "Редактор возможности",
  bulk: "Массовое приглашение",
  result: "Результат операции",
  member: "Участник",
  comment: "Комментарий",
  meeting: "Новая встреча",
  "complete-meeting": "Итоги встречи с наставником",
  "edit-comment": "Редактирование комментария",
  "delete-comment": "Скрытие комментария",
  reschedule: "Перенос встречи с наставником",
  notifications: "Уведомления Клуба",
  preview: "Предпросмотр возможности",
  adjust: "Корректировка",
  anomaly: "Разбор сигнала",
  settings: "Настройки",
  sections: "Все разделы",
  integration: "Интеграции",
};
function ServiceAction({ application, fields, save, busy }) {
  const [action, choose] = React.useState("");
  const [now, updateTime] = React.useState(Date.now);
  React.useEffect(() => {
    if (!application.slot) return;
    const remaining = Date.parse(application.slot) - now;
    if (remaining <= 0) return;
    const timer = setTimeout(
      () => updateTime(Date.now()),
      Math.min(remaining + 25, 2_000_000_000),
    );
    return () => clearTimeout(timer);
  }, [application.slot, now]);
  const state = application.status;
  const started = Boolean(
    application.slot && Date.parse(application.slot) <= now,
  );
  const available = {
    SUBMITTED: ["ACCEPTED", "REJECTED", "CANCELLED"],
    ACCEPTED: ["SCHEDULED", "REJECTED", "CANCELLED"],
    SCHEDULED: ["SCHEDULED", "COMPLETED", "NO_SHOW", "CANCELLED"],
  }[state];
  const labels = {
    ACCEPTED: "Принять в работу",
    REJECTED: "Отклонить",
    SCHEDULED: state === "SCHEDULED" ? "Перенести встречу" : "Назначить время",
    COMPLETED: "Подтвердить оказание",
    NO_SHOW: "Отметить неявку",
    CANCELLED: "Отменить и вернуть резерв",
  };
  const rescheduling = state === "SCHEDULED" && action === "SCHEDULED";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(
          "transition",
          { id: application.id, ...fields(event) },
          "Изменения сохранены",
        );
      }}
    >
      <Field label="Следующее действие">
        <select
          name="status"
          value={action}
          onChange={(e) => choose(e.target.value)}
          required
        >
          <option value="">Выберите действие</option>
          {available.map((s) => (
            <option
              key={s}
              value={s}
              disabled={!started && ["COMPLETED", "NO_SHOW"].includes(s)}
            >
              {labels[s]}
            </option>
          ))}
        </select>
      </Field>
      {state === "SCHEDULED" && !started && (
        <p className="muted">
          Оказание услуги и неявку можно отметить после начала встречи.
        </p>
      )}
      {action === "SCHEDULED" && (
        <Field label="Дата и время, МСК">
          <input name="slot" type="datetime-local" required />
        </Field>
      )}
      {(rescheduling ||
        ["CANCELLED", "REJECTED", "NO_SHOW"].includes(action)) && (
        <Field label={rescheduling ? "Причина переноса" : "Причина решения"}>
          <input name="reason" required maxLength={500} />
        </Field>
      )}
      {action === "COMPLETED" && <ResultFields />}
      <button className="primary" disabled={!action || busy}>
        Сохранить действие
      </button>
    </form>
  );
}

function ResultFields() {
  return (
    <>
      <Field label="Результат для студента">
        <textarea name="outcome" rows={2} maxLength={1000} />
      </Field>
      <Field label="Следующий шаг">
        <input name="nextStep" maxLength={500} />
      </Field>
    </>
  );
}

export default function Modals({
  modal,
  close,
  setModal,
  data,
  act,
  busy,
  go,
  navs,
  light,
  setLight,
  selected,
  setSelected,
  person,
}) {
  if (!modal) return null;
  const role = data.user.role,
    me = data.people.find((p) => p.id === data.user.id);
  const save = async (action, body, message) => {
    if (await act(action, body, message)) close();
  };
  const fields = (e) => {
    const values = Object.fromEntries(new FormData(e.target));
    for (const key of ["slot", "date", "availableFrom", "availableTo"])
      if (values[key] && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(values[key]))
        values[key] += ":00+03:00";
    return values;
  };
  return (
    <Modal title={titles[modal.type] || "Клуб лидеров"} onClose={close}>
      {modal.type === "join" && (
        <>
          <p>
            После подтверждения будут открыты пять отдельных лимитов общей
            суммой 100 000 условных баллов. Они не являются деньгами и не
            перераспределяются между направлениями.
          </p>
          <div className="limits-list">
            {Object.entries(data.categories).map(([k, c]) => (
              <div className="split" key={k}>
                <span>{c.title}</span>
                <strong>{fmt(c.limit)}</strong>
              </div>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save("accept", {}, "Добро пожаловать в Клуб!");
            }}
          >
            <label className="check-label">
              <input required type="checkbox" /> Ознакомлен с условиями участия
              и раздельными лимитами
            </label>
            <p className="muted">
              {data.integration.identity === "DEMO"
                ? "В демонстрации действуют учебные условия по проекту положения. Вступление оформляется только в тестовом реестре."
                : "Основание программы — " + data.policy}
            </p>
            {!data.features.requestVerified && (
              <p>
                Потребуется подтверждённое заявление.{" "}
                <a
                  href="https://mospolytech.ru/postupayushchim/toptalentclub/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Страница Клуба и форма вступления
                </a>
              </p>
            )}
            <button
              className="primary"
              disabled={
                busy ||
                !data.features.activationOpen ||
                !data.features.requestVerified
              }
            >
              Подтвердить вступление
            </button>
          </form>
        </>
      )}
      {modal.type === "decline" && (
        <>
          <p>
            Предложение будет отмечено как отклонённое. Для повторного
            рассмотрения потребуется обращение к команде Клуба.
          </p>
          <button
            className="danger"
            disabled={busy}
            onClick={() => save("decline", {}, "Отказ сохранён")}
          >
            Подтвердить отказ
          </button>
        </>
      )}
      {modal.type === "opportunity" && (
        <OpportunityDetail
          id={modal.o.id}
          data={data}
          student={me}
          busy={busy}
          openApplication={(a) => setModal({ type: "application", a })}
          openOverview={() => {
            close();
            go("overview");
          }}
          onApply={async (payload) => {
            if (
              await act(
                "apply",
                payload,
                "Заявка отправлена. Баллы зарезервированы.",
              )
            ) {
              close();
              go("applications");
            }
          }}
        />
      )}
      {modal.type === "application" &&
        (() => {
          const a =
            data.applications.find((x) => x.id === modal.a.id) || modal.a;
          const cancelHours = a.terms?.config?.cancelHours || 0;
          const cutoff =
            a.slot &&
            cancelHours &&
            Date.parse(a.slot) - Date.now() < cancelHours * 3600000;
          return (
            <>
              <div className="split">
                <h3>{a.title}</h3>
                <Badge value={a.status} />
              </div>
              <p>
                Стоимость: <strong>{fmt(a.cost)} баллов</strong> · версия{" "}
                {a.version}
              </p>
              <p>
                Создана: {date(a.created)}
                <br />
                Желаемая дата: {a.requested || "Не указана"}
                <br />
                Назначено: {date(a.slot)}
              </p>
              {a.comment && <blockquote>{a.comment}</blockquote>}
              {(a.outcome || a.nextStep) && (
                <section className="summary-box">
                  <h3>Итоги встречи</h3>
                  {a.outcome && <p>{a.outcome}</p>}
                  {a.nextStep && (
                    <p>
                      <strong>Следующий шаг</strong>
                      <br />
                      {a.nextStep}
                    </p>
                  )}
                </section>
              )}
              {a.answer && (
                <div className="summary-box">
                  <strong>
                    {a.terms?.config?.questionLabel ||
                      "Дополнительные сведения"}
                  </strong>
                  <p>{a.answer}</p>
                </div>
              )}
              {a.terms?.description && (
                <details>
                  <summary>Условия на момент подачи</summary>
                  <p>{a.terms.description}</p>
                  <p>
                    Отмена: {a.terms.config?.cancelHours || 0} часов до слота.
                    Неявка:{" "}
                    {a.terms.config?.noShowPolicy === "DEBIT"
                      ? "списание"
                      : "возврат резерва"}
                    .
                  </p>
                </details>
              )}
              <small className="mono">Заявка {a.id}</small>
              {a.changeStatus && (
                <section
                  className="summary-box"
                  aria-label="Обращение оператору"
                >
                  <strong>
                    {a.changeKind === "CANCEL"
                      ? "Запрос отмены"
                      : "Запрос переноса"}{" "}
                    · {a.changeStatus === "OPEN" ? "ждёт решения" : "обработан"}
                  </strong>
                  <p>{a.changeMessage}</p>
                </section>
              )}
              {["operator", "admin"].includes(role) &&
                ["SUBMITTED", "ACCEPTED", "SCHEDULED"].includes(a.status) && (
                  <ServiceAction
                    key={a.id + a.status}
                    application={a}
                    {...{ fields, save, busy }}
                  />
                )}
              {role === "student" &&
                a.status === "SCHEDULED" &&
                a.changeStatus !== "OPEN" && (
                  <details>
                    <summary>Попросить оператора о переносе или отмене</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        save(
                          "request-change",
                          { id: a.id, ...fields(e) },
                          "Обращение передано оператору",
                        );
                      }}
                    >
                      <Field label="Что нужно изменить">
                        <select name="kind">
                          <option value="RESCHEDULE">Перенести встречу</option>
                          <option value="CANCEL">Отменить встречу</option>
                        </select>
                      </Field>
                      <Field label="Сообщение оператору">
                        <textarea
                          name="message"
                          rows={2}
                          maxLength={500}
                          required
                        />
                      </Field>
                      <p className="muted">
                        До решения оператора время и резерв баллов сохраняются.
                      </p>
                      <button className="secondary" disabled={busy}>
                        Передать оператору
                      </button>
                    </form>
                  </details>
                )}
              {role === "student" && !!cutoff && a.status === "SCHEDULED" && (
                <p className="muted">
                  Срок самостоятельной отмены истёк. Воспользуйтесь обращением к
                  оператору.
                </p>
              )}
              {role === "student" &&
                !cutoff &&
                ["SUBMITTED", "ACCEPTED", "SCHEDULED"].includes(a.status) && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      save(
                        "transition",
                        { id: a.id, status: "CANCELLED", ...fields(e) },
                        "Заявка отменена, резерв возвращён",
                      );
                    }}
                  >
                    <Field label="Причина отмены">
                      <input name="reason" required maxLength="500" />
                    </Field>
                    <button className="danger" disabled={busy}>
                      Отменить и вернуть резерв
                    </button>
                  </form>
                )}
              <h3>Комментарии</h3>
              {data.comments
                .filter((c) => c.application === a.id)
                .map((c) => (
                  <div className="comment" key={c.id}>
                    <span className="comment-label">
                      {c.visibility === "INTERNAL"
                        ? "Служебный — студент не видит"
                        : "Комментарий студенту"}
                    </span>
                    <p>{c.text}</p>
                    {(c.actor === data.user.id || role === "admin") && (
                      <div className="button-row">
                        <button
                          className="text-button"
                          onClick={() => setModal({ type: "edit-comment", c })}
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
                  </div>
                ))}
              {role !== "student" && (
                <button
                  className="secondary"
                  onClick={() =>
                    setModal({
                      type: "comment",
                      p: data.people.find((p) => p.id === a.person),
                      a,
                    })
                  }
                >
                  <Plus size={18} /> Добавить комментарий
                </button>
              )}
            </>
          );
        })()}
      {modal.type === "editor" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = fields(e);
            save(
              "opportunity",
              {
                ...f,
                id: modal.o?.id,
                cost: Number(f.cost),
                quota: Number(f.quota),
                perMemberLimit: Number(f.perMemberLimit),
                cancelHours: Number(f.cancelHours),
                questionRequired: f.questionRequired === "on",
                faculties: (f.faculties || "")
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
              },
              "Версия карточки сохранена",
            );
          }}
        >
          <Field label="Название">
            <input
              name="title"
              required
              maxLength="150"
              defaultValue={modal.o?.title}
            />
          </Field>
          <div className="form-grid">
            <Field label="Направление">
              <select
                name="category"
                defaultValue={modal.o?.category || "development"}
              >
                {Object.entries(data.categories).map(([k, c]) => (
                  <option key={k} value={k}>
                    {c.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Стоимость, баллы">
              <input
                name="cost"
                type="number"
                min="0"
                max="30000"
                step="1"
                required
                defaultValue={modal.o?.cost || 0}
              />
            </Field>
            <Field label="Общая квота">
              <input
                name="quota"
                type="number"
                min="1"
                max="10000"
                step="1"
                required
                defaultValue={modal.o?.quota || 10}
              />
            </Field>
            <Field label="Владелец">
              <select name="owner" defaultValue={modal.o?.owner || "club"}>
                <option value="club">Команда Клуба</option>
                <option value="dpo">Центр ДПО</option>
                <option value="career">Карьерный центр</option>
                <option value="merch">Мерч Политеха</option>
              </select>
            </Field>
          </div>
          <Field label="Описание и условия">
            <textarea
              name="description"
              required
              rows="5"
              maxLength="5000"
              defaultValue={modal.o?.description}
            />
          </Field>
          <details className="editor-options" open>
            <summary>Доступность и правила заявки</summary>
            <div className="form-grid">
              <Field label="Приём заявок с (МСК)">
                <input
                  name="availableFrom"
                  type="datetime-local"
                  defaultValue={moscowInput(modal.o?.availableFrom)}
                />
              </Field>
              <Field label="Приём заявок по (МСК)">
                <input
                  name="availableTo"
                  type="datetime-local"
                  defaultValue={moscowInput(modal.o?.availableTo)}
                />
              </Field>
              <Field label="Заявок на участника, максимум">
                <input
                  name="perMemberLimit"
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  required
                  defaultValue={modal.o?.perMemberLimit || 10}
                />
              </Field>
              <Field label="Отмена не позднее, часов до слота">
                <input
                  name="cancelHours"
                  type="number"
                  min="0"
                  max="720"
                  step="1"
                  required
                  defaultValue={modal.o?.cancelHours || 0}
                />
              </Field>
            </div>
            <Field label="Факультеты (через запятую; пусто — все)">
              <input
                name="faculties"
                maxLength="1000"
                defaultValue={modal.o?.faculties?.join(", ")}
              />
            </Field>
            <Field label="При неявке">
              <select
                name="noShowPolicy"
                defaultValue={modal.o?.noShowPolicy || "RELEASE"}
              >
                <option value="RELEASE">Вернуть резерв</option>
                <option value="DEBIT">
                  Списать резерв по утверждённому правилу
                </option>
              </select>
            </Field>
            <Field label="Дополнительный вопрос участнику">
              <input
                name="questionLabel"
                maxLength="300"
                defaultValue={modal.o?.questionLabel}
              />
            </Field>
            <label className="check-label">
              <input
                name="questionRequired"
                type="checkbox"
                defaultChecked={modal.o?.questionRequired}
              />{" "}
              Ответ на вопрос обязателен
            </label>
          </details>
          <Field label="Статус публикации">
            <select name="status" defaultValue={modal.o?.status || "DRAFT"}>
              {["DRAFT", "PUBLISHED", "PAUSED", "ARCHIVED"].map((s) => (
                <option key={s} value={s}>
                  {states[s] || s}
                </option>
              ))}
            </select>
          </Field>
          <p className="muted">
            Сохранение создаёт новую версию. Условия существующих заявок
            сохраняются.
          </p>
          <button
            type="button"
            className="secondary"
            onClick={(e) => {
              const form = e.currentTarget.form;
              if (!form.reportValidity()) return;
              const f = fields({ target: form });
              setModal({
                type: "preview",
                o: {
                  ...f,
                  id: modal.o?.id,
                  cost: Number(f.cost),
                  quota: Number(f.quota),
                  perMemberLimit: Number(f.perMemberLimit),
                  cancelHours: Number(f.cancelHours),
                  questionRequired: f.questionRequired === "on",
                  faculties: (f.faculties || "")
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                },
              });
            }}
          >
            Предпросмотр карточки
          </button>
          <button className="primary" disabled={busy}>
            Сохранить версию
          </button>
        </form>
      )}
      {modal.type === "preview" && (
        <>
          <Icon category={modal.o.category} />
          <h2>{modal.o.title}</h2>
          <p>{modal.o.description}</p>
          <p>
            <strong>{fmt(modal.o.cost)} баллов</strong> · {modal.o.quota} мест
          </p>
          <p>Направление: {data.categories[modal.o.category].title}</p>
          <p>
            Окно:{" "}
            {modal.o.availableFrom ? date(modal.o.availableFrom) : "без начала"}{" "}
            —{" "}
            {modal.o.availableTo ? date(modal.o.availableTo) : "без окончания"}
          </p>
          <p>
            При неявке:{" "}
            {modal.o.noShowPolicy === "DEBIT" ? "списание" : "возврат резерва"}.
            Отмена: {modal.o.cancelHours} ч. до слота.
          </p>
          {modal.o.questionLabel && (
            <Field label={modal.o.questionLabel}>
              <textarea
                disabled
                placeholder={
                  modal.o.questionRequired
                    ? "Обязательный ответ"
                    : "Необязательный ответ"
                }
              />
            </Field>
          )}
          <button
            className="secondary"
            onClick={() => setModal({ type: "editor", o: modal.o })}
          >
            Вернуться в редактор
          </button>
        </>
      )}
      {modal.type === "bulk" && (
        <>
          <p>
            Выбрано: {selected.length}. Вступление откроется только при наличии
            верифицированного основания. Повторная обработка пропустит уже
            приглашённых.
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              const r = await act(
                "offer",
                { people: selected },
                "Массовая операция выполнена",
              );
              if (r) {
                setModal({ type: "result", items: r.items });
                setSelected([]);
              }
            }}
          >
            Подтвердить открытие вступления
          </button>
        </>
      )}
      {modal.type === "result" && (
        <Table heads={["Участник", "Результат", "Причина"]}>
          {modal.items.map((i) => (
            <tr key={i.id}>
              <td>{data.people.find((p) => p.id === i.id)?.name || i.id}</td>
              <td>
                {i.status === "SUCCESS"
                  ? "Приглашён"
                  : i.status === "SKIPPED"
                    ? "Пропущен"
                    : "Ошибка"}
              </td>
              <td>{i.reason || "Готово"}</td>
            </tr>
          ))}
        </Table>
      )}
      {modal.type === "member" && (
        <>
          <h3>{modal.p.name}</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(
                "assign",
                { person: modal.p.id, ...fields(e) },
                "Наставник назначен",
              );
            }}
          >
            <Field label="Наставник">
              <select name="mentor" defaultValue={modal.p.mentor || "mentor-1"}>
                {data.staff
                  .filter((s) => s.role === "mentor")
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </Field>
            <button className="primary" disabled={busy}>
              Назначить
            </button>
          </form>
          {["ACTIVE", "SUSPENDED"].includes(modal.p.status) && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save(
                  "membership",
                  { person: modal.p.id, ...fields(e) },
                  "Статус участия обновлён",
                );
              }}
            >
              <Field label="Статус участия">
                <select name="status">
                  {(modal.p.status === "ACTIVE"
                    ? ["SUSPENDED", "EXITED"]
                    : ["ACTIVE", "EXITED"]
                  ).map((s) => (
                    <option value={s} key={s}>
                      {states[s]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Основание">
                <textarea name="reason" required maxLength="1000" />
              </Field>
              <button className="secondary" disabled={busy}>
                Изменить статус
              </button>
            </form>
          )}
        </>
      )}
      {modal.type === "edit-comment" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(
              "edit-comment",
              { id: modal.c.id, ...fields(e) },
              "Новая версия комментария сохранена",
            );
          }}
        >
          <p>
            {modal.c.visibility === "INTERNAL"
              ? "Служебный — студент не видит"
              : "Комментарий виден студенту"}
            . Видимость остаётся прежней.
          </p>
          <Field label="Текст комментария">
            <textarea
              name="text"
              required
              rows="5"
              maxLength="3000"
              defaultValue={modal.c.text}
            />
          </Field>
          <button className="primary" disabled={busy}>
            Сохранить новую версию
          </button>
        </form>
      )}
      {modal.type === "delete-comment" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(
              "delete-comment",
              { id: modal.c.id, ...fields(e) },
              "Комментарий скрыт, история сохранена",
            );
          }}
        >
          <p>
            Комментарий исчезнет из текущего просмотра. Предыдущие версии
            сохранятся для аудита.
          </p>
          <Field label="Причина удаления">
            <input name="reason" required maxLength="500" />
          </Field>
          <button className="danger" disabled={busy}>
            Скрыть комментарий
          </button>
        </form>
      )}
      {modal.type === "reschedule" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(
              "reschedule-meeting",
              { id: modal.m.id, ...fields(e) },
              "Встреча перенесена",
            );
          }}
        >
          <p>{modal.m.topic}</p>
          <Field label="Новое время, МСК">
            <input
              type="datetime-local"
              name="date"
              required
              defaultValue={moscowInput(modal.m.date)}
            />
          </Field>
          <Field label="Причина переноса">
            <input name="reason" required maxLength="500" />
          </Field>
          <button className="primary" disabled={busy}>
            Перенести встречу
          </button>
        </form>
      )}
      {modal.type === "notifications" && (
        <>
          <h3>Сообщения Клуба</h3>
          {!(data.notifications || []).length && (
            <p>Новых сообщений пока нет.</p>
          )}
          {data.notifications?.map((n) => (
            <div className="comment" key={n.id}>
              <p>{n.text}</p>
              <small>{date(n.created)}</small>
              {!n.read && (
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    act(
                      "read-notification",
                      { id: n.id },
                      "Сообщение прочитано",
                    )
                  }
                >
                  Отметить прочитанным
                </button>
              )}
            </div>
          ))}
        </>
      )}
      {modal.type === "comment" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(
              "comment",
              { person: modal.p.id, application: modal.a?.id, ...fields(e) },
              "Комментарий сохранён",
            );
          }}
        >
          <p>{modal.p.name}</p>
          <Field label="Кто увидит комментарий">
            <select name="visibility" required>
              <option value="STUDENT_VISIBLE">
                Студент и команда сопровождения
              </option>
              <option value="INTERNAL">Служебный — студент НЕ видит</option>
            </select>
          </Field>
          <Field label="Текст">
            <textarea name="text" required rows="5" maxLength="3000" />
          </Field>
          <button className="primary" disabled={busy}>
            Сохранить комментарий
          </button>
        </form>
      )}
      {modal.type === "complete-meeting" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(
              "complete-meeting",
              { id: modal.m.id, ...fields(e) },
              "Встреча зафиксирована",
            );
          }}
        >
          <p>
            {modal.m.topic} · {date(modal.m.date)}
          </p>
          <ResultFields />
          <button className="primary" disabled={busy}>
            Подтвердить проведение
          </button>
        </form>
      )}
      {modal.type === "meeting" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save("meeting", fields(e), "Встреча запланирована");
          }}
        >
          <Field label="Студент">
            <select name="person" defaultValue={modal.p?.id}>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Дата и время, МСК">
            <input type="datetime-local" name="date" required />
          </Field>
          <Field label="Тема и цель встречи">
            <textarea name="topic" required maxLength="500" />
          </Field>
          <button className="primary" disabled={busy}>
            Запланировать
          </button>
        </form>
      )}
      {modal.type === "adjust" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = fields(e);
            save(
              "adjust",
              { ...f, amount: Number(f.amount) },
              "Компенсирующая запись создана",
            );
          }}
        >
          <Field label="Участник">
            <select name="person" defaultValue={person?.id}>
              {data.people
                .filter((p) => p.status === "ACTIVE")
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Направление">
            <select name="category">
              {Object.entries(data.categories).map(([k, c]) => (
                <option key={k} value={k}>
                  {c.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Изменение доступных баллов (со знаком)">
            <input
              type="number"
              name="amount"
              step="1"
              min="-30000"
              max="30000"
              required
            />
          </Field>
          <Field label="Основание и ссылка на решение">
            <textarea name="reason" required maxLength="3000" />
          </Field>
          <p className="muted">
            Сумма доступного, зарезервированного и использованного не может
            превысить лимит направления.
          </p>
          <button className="primary" disabled={busy}>
            Создать запись
          </button>
        </form>
      )}
      {modal.type === "anomaly" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(
              "resolve-anomaly",
              { id: modal.a.id, ...fields(e) },
              "Решение зафиксировано",
            );
          }}
        >
          <p>
            {modal.a.person} · {modal.a.reason}
          </p>
          <Field label="Решение">
            <select name="status">
              {["IN_REVIEW", "EXPECTED", "RESOLVED", "ESCALATED"].map((s) => (
                <option key={s} value={s}>
                  {states[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Результат проверки">
            <textarea required name="reason" maxLength="3000" />
          </Field>
          <button className="primary" disabled={busy}>
            Сохранить решение
          </button>
        </form>
      )}
      {modal.type === "settings" && (
        <>
          <button className="secondary" onClick={() => setLight(!light)}>
            {light ? "Включить тёмную тему" : "Включить светлую тему"}
          </button>
          <div className="notice">
            <LockKey size={24} />
            <p>
              Права назначаются на сервере. Настройки входа и интеграций
              изменяются ИТ-командой в закрытой конфигурации.
            </p>
          </div>
        </>
      )}
      {modal.type === "sections" && (
        <>
          {navs.map(([k, v]) => (
            <button
              className="section-link"
              key={k}
              onClick={() => {
                close();
                go(k);
              }}
            >
              {v}
            </button>
          ))}
        </>
      )}
      {modal.type === "integration" && (
        <>
          <p>
            Bitrix24: серверный REST-адаптер и очередь outbox. Для включения
            нужны тестовый портал, entityTypeId, коды полей и интеграционная
            учётная запись.
          </p>
          <p>
            ЕУЗ: переиспользование действующей сессии ЛК. Сервер проверяет
            подпись JWT, issuer, audience и срок действия. Конкретный протокол
            необходимо подтвердить у владельца ЛК.
          </p>
          <p className="muted">
            Секреты в интерфейс не вводятся. Инструкция — docs/integrations.md.
          </p>
        </>
      )}
    </Modal>
  );
}
