import { calculateEconomy } from "./economy.js";
import React, { useState } from "react";
import { Users, WarningCircle } from "@phosphor-icons/react";
import { Field, fmt } from "./shared.jsx";
export default function Implementation() {
  const [e, setE] = useState({
    participants: 700,
    dpoRate: 50,
    dpoCost: 12000,
    merchRate: 70,
    merchCost: 2500,
    mentorHours: 18,
    hourCost: 700,
    digital: 600000,
    other: 300000,
  });
  const { n, minimum, dpo, merch, mentor, total } = calculateEconomy(e);
  return (
    <>
      <div className="section-title">
        <div>
          <h2>Подготовка к внедрению</h2>
          <p className="muted">
            Рабочий сценарий. Ставки и объёмы ниже — допущения для расчёта.
          </p>
        </div>
      </div>
      <div className="bottom-grid">
        <section className="panel">
          <h3>Экономика годового набора</h3>
          <div className="form-grid">
            {Object.entries({
              participants: "Участников",
              dpoRate: "Используют ДПО, %",
              dpoCost: "ДПО, ₽/чел.",
              merchRate: "Получат мерч, %",
              merchCost: "Мерч, ₽/чел.",
              mentorHours: "Часов на наставника в год",
              hourCost: "Полная стоимость часа, ₽",
              digital: "Цифровой контур, ₽/год",
              other: "Прочие расходы, ₽/год",
            }).map(([k, label]) => (
              <Field key={k} label={label}>
                <input
                  type="number"
                  min="0"
                  max={
                    k.endsWith("Rate")
                      ? 100
                      : k === "participants"
                        ? 10000
                        : 100000000
                  }
                  value={e[k]}
                  onChange={(ev) =>
                    setE({
                      ...e,
                      [k]: Math.max(
                        0,
                        Math.min(
                          Number(ev.target.max),
                          Number(ev.target.value) || 0,
                        ),
                      ),
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <div className="cost-total">
            <span>Расчётная потребность</span>
            <strong>{fmt(Math.round(total))} ₽</strong>
            <small>Сценарий, не утверждённый бюджет</small>
          </div>
        </section>
        <section className="panel">
          <h3>Из чего складывается бюджет</h3>
          {[
            ["ДПО", dpo],
            ["Мерч", merch],
            ["Наставничество", mentor],
            ["Цифровой контур", e.digital],
            ["Прочие расходы", e.other],
          ].map(([label, v]) => (
            <div className="metric" key={label}>
              <div className="split">
                <span>{label}</span>
                <strong>{fmt(Math.round(v))} ₽</strong>
              </div>
              <progress value={v} max={total || 1} />
            </div>
          ))}
          <div className="notice">
            <Users size={24} />
            <p>
              По пять студентов на человека — <strong>{n} наставников</strong>.
              При нагрузке до шести студентов потребуется минимум {minimum}.
            </p>
          </div>
          <div className="notice">
            <WarningCircle size={24} />
            <p>
              Сверьте расчёт с лимитом на выбранный год и уточните у
              подразделений, сколько мест они готовы предоставить.
            </p>
          </div>
        </section>
      </div>
      <section className="panel">
        <h3>Последовательность внедрения в Политехе</h3>
        <ol className="steps">
          {[
            [
              "Зафиксировать правила и владельца продукта",
              "Команда Клуба и руководитель проекта согласуют критерии вступления и пять лимитов. Затем утверждают положение и техническое задание.",
            ],
            [
              "Подтвердить реестр и идентификаторы",
              "Приёмная комиссия + ИТ: предметные баллы и олимпиадные основания, master personId, группа, проверка дублей. Средний балл не использовать как автоматический допуск.",
            ],
            [
              "Согласовать мощность услуг и финансирование",
              "ДПО, карьерный блок, факультеты и финансовая служба: квоты, полная себестоимость, календарь и операторы. Утвердить пул наставников и нагрузку.",
            ],
            [
              "Подключить тестовые Bitrix и ЕУЗ",
              "ИТ: смарт-процессы, коды полей и интеграционная учётная запись; владелец ЛК: протокол идентификации и соответствие master personId.",
            ],
            [
              "Провести закрытый пилот",
              "10–20 добровольцев, 2–4 наставника, оператор каждого направления. Проверить полный цикл, отмену, сбой CRM, повтор команды и восстановление из копии.",
            ],
            [
              "Встроить модуль и открыть набор",
              "Команда ЛК переносит ClubApp в штатную оболочку. ИТ разворачивает API в контуре Университета, TLS, мониторинг и резервное копирование. Команда Клуба подписывает протокол приёмки.",
            ],
          ].map(([t, d]) => (
            <li key={t}>
              <strong>{t}</strong>
              <p>{d}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
