import React, { useState } from "react";
import { api, Table, date } from "./shared.jsx";
import mappingTemplate from "../docs/bitrix-mapping.example.json";

export function MentorRoster({ data }) {
  const mentors = data.staff.filter((m) => m.role === "mentor");
  if (!mentors.length) return null;
  return (
    <details className="panel club-roster" open={!!data.demo}>
      <summary>Наставники и встречи · {mentors.length}</summary>
      <Table
        label="Наставники и встречи"
        heads={[
          "Наставник",
          "Подопечные",
          "Проведено",
          "Запланировано",
          "Последняя встреча",
        ]}
      >
        {mentors.map((m) => {
          const supervised = data.people.filter(
            (p) => p.mentor === m.id && p.status === "ACTIVE",
          );
          const meetings = data.meetings.filter((row) => row.mentor === m.id);
          const completed = meetings.filter(
            (row) => row.status === "COMPLETED",
          );
          const recent = completed.at(-1);
          return (
            <tr key={m.id}>
              <td>{m.name}</td>
              <td>{supervised.length} из 6</td>
              <td>{completed.length}</td>
              <td>
                {meetings.filter((row) => row.status === "SCHEDULED").length}
              </td>
              <td>
                {recent ? (
                  <>
                    {recent.topic}
                    <small className="block muted">{date(recent.date)}</small>
                  </>
                ) : (
                  "Пока нет"
                )}
              </td>
            </tr>
          );
        })}
      </Table>
    </details>
  );
}

export function DemoControls({ data, refresh, notify }) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const { empty, version } = data.demo;
  const isPages = import.meta.env?.MODE === "pages";
  async function change() {
    setSaving(true);
    try {
      await api("/admin/demo-data", {
        method: "POST",
        body: JSON.stringify({
          action: empty ? "restore" : "clear",
          version,
          confirm: true,
        }),
      });
      setConfirming(false);
      await refresh();
      notify(empty ? "Примеры восстановлены" : "Тестовые данные удалены");
    } catch (e) {
      notify(e.message, true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="panel admin-demo" aria-label="Тестовые данные">
      <h3>Тестовые данные</h3>
      <p>
        {empty
          ? "Учебная база пуста. Восстановите примеры для просмотра всех четырёх ролей."
          : "В реестре " +
            data.people.length +
            " чел. · Наставников " +
            data.staff.length +
            " · Проведено встреч " +
            data.meetings.filter((m) => m.status === "COMPLETED").length +
            " · Возможностей " +
            data.opportunities.length}
      </p>
      {!empty && (
        <p className="muted">
          {isPages
            ? "Изменения видны только в этой вкладке."
            : "Общая учебная база этой локальной демонстрации."}{" "}
          Связи с рабочей базой университета нет.
        </p>
      )}
      {confirming && !empty ? (
        <div role="group" aria-label="Подтверждение удаления">
          <p>
            Удалить участников, наставников, каталог, заявки, встречи, отчёты и
            историю действий из этой демонстрации? Позже можно вернуть исходные
            примеры. Ваши правки будут потеряны.
          </p>
          <div className="button-row">
            <button
              type="button"
              className="secondary"
              disabled={saving}
              onClick={() => setConfirming(false)}
            >
              Отмена
            </button>
            <button
              type="button"
              className="danger"
              disabled={saving}
              onClick={change}
            >
              Подтвердить удаление
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="secondary"
          disabled={saving}
          onClick={() => (empty ? change() : setConfirming(true))}
        >
          {empty ? "Восстановить тестовые данные" : "Удалить тестовые данные"}
        </button>
      )}
    </section>
  );
}
const results = {
  NOT_CONFIGURED:
    "На сервере не задан входящий вебхук. Обратитесь к администратору сервера.",
  SCHEMA_UNAVAILABLE:
    "Не удалось прочитать структуру процесса. Проверьте вебхук, права CRM и название «Участники клуба».",
  KEY_MISMATCH:
    "Нужен одиночный доступный для записи строковый ключ STUDENT_ID.",
  MEMBER_ONLY:
    "Карточка участника найдена. Подготовьте файл соответствий для обмена.",
  CARD_MISMATCH:
    "В конфигурации не совпадают тип участника, воронка или внешний ключ.",
  MAPPING_ERROR:
    "Не все поля или справочники совпали. Запустите проверку на сервере для получения подробностей.",
  SCHEMA_VERIFIED:
    "Сопоставленные поля проверены. Перед включением обмена проведите контрольную запись на закрытом стенде.",
};
const processTitles = {
  member: "Участники",
  application: "Заявки",
  opportunity: "Возможности",
  "operator-instructions": "Поручения",
};

function downloadTemplate(member, categoryId) {
  const template = structuredClone(mappingTemplate);
  if (member) {
    template.member.entityTypeId = member.entityTypeId;
    template.member.categoryId = Number(categoryId);
    template.member.externalKeyField = member.studentKey;
    if (member.groupField) template.member.fields.group = member.groupField;
    else delete template.member.fields.group;
  }
  const link = document.createElement("a");
  link.download = "bitrix-mapping.draft.json";
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(template, null, 2)], { type: "application/json" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function BitrixPanel({ data, configured }) {
  const sandbox = data.integration.identity === "DEMO";
  const [result, setResult] = useState(null);
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const member = result?.member;
  async function check() {
    setBusy(true);
    try {
      const response = await api("/admin/bitrix/check", {
        method: "POST",
        body: "{}",
      });
      setResult(response);
      const categories = response.member?.categories || [];
      setCategory(
        String(
          response.categoryId ||
            (categories.length === 1 ? categories[0].id : ""),
        ),
      );
    } catch (error) {
      setResult({ status: "SCHEMA_UNAVAILABLE", error: error.message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel admin-crm" aria-label="Связь с Битрикс24">
      <h3>Битрикс24 · REST API</h3>
      <p>
        {sandbox
          ? "Учебный режим. Запросы в CRM отключены. На сервере университета здесь можно проверить карточку и выбрать воронку."
          : configured
            ? "На сервере заданы параметры обмена. Проверьте их соответствие текущей структуре CRM."
            : "Администратор сервера указывает адрес вебхука в защищённом окружении. Для сверки полей достаточно прав чтения."}
      </p>
      <p className="muted">
        Участник связан с карточкой по STUDENT_ID. При сверке портал читает
        только описание полей и воронок. Данные студентов не запрашиваются.
      </p>
      {!sandbox && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={check}
        >
          {busy ? "Сверяем поля…" : "Проверить поля Битрикс24"}
        </button>
      )}
      {result && (
        <div role="status" className="crm-result">
          <strong>{result.error || results[result.status]}</strong>
          {member && (
            <>
              <p>
                «Участники клуба» · тип {member.entityTypeId} · найдено полей{" "}
                {member.found} из {member.expected} · записей изменено 0
              </p>
              {member.missing.length > 0 && (
                <p>Отсутствуют {member.missing.join(", ")}</p>
              )}
              <label>
                Воронка участников
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">Выберите воронку</option>
                  {member.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.id}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {result.checks?.map((c) => (
            <p key={c.type}>
              {processTitles[c.type]} · {c.entityTypeId} · поля проверены
            </p>
          ))}
        </div>
      )}
      <details>
        <summary>Настройка после размещения в Политехе</summary>
        <ol>
          <li>
            В закрытом окружении сервера задайте <code>BITRIX_WEBHOOK_URL</code>
            . Не вставляйте секреты в браузер и в Git.
          </li>
          <li>
            Сверьте карточку участника и выберите воронку. Скачайте шаблон и
            заполните соответствия для заявок и возможностей.
          </li>
          <li>
            Сохраните файл вне Git, задайте <code>BITRIX_MAPPING_FILE</code> и
            повторите проверку. Поручения оператора подключаются отдельным
            файлом.
          </li>
        </ol>
        <button
          type="button"
          className="secondary"
          disabled={!!member && (!category || !member.keyReady)}
          onClick={() => downloadTemplate(member, category)}
        >
          {member
            ? "Скачать черновик с выбранной воронкой"
            : "Скачать шаблон соответствий"}
        </button>
      </details>
    </section>
  );
}
