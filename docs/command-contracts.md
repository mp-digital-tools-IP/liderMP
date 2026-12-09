# Команды API

Все команды: POST `/api/commands/{action}`, JSON body, `Idempotency-Key`; роль берётся из проверенной сессии, не из body. Даты/время передаются ISO 8601 с явным offset. Браузер преобразует ввод МСК в +03:00; хранение — UTC. Ошибки 400/403/409 не меняют данные. Повтор ключа с другим body отклоняется.

| action | Роль | Основные поля |
|---|---|---|
| offer | admin | people: массив personId; возвращает items с SUCCESS/SKIPPED/ERROR |
| accept / decline | student | Пустой объект; собственное действующее предложение |
| apply | student ACTIVE | opportunity, version, requested?, comment?, answer? |
| request-change | student own | id назначенной заявки, kind RESCHEDULE / CANCEL, message до 500 знаков. До решения сохраняется резерв |
| transition | student own / operator scoped / admin | id заявки, status, slot для SCHEDULED, reason для отмены/отказа/неявки/переноса. Повтор SCHEDULED переносит время; COMPLETED и NO_SHOW доступны после начала по часам сервера. outcome и nextStep видны студенту |
| comment | mentor assigned / operator scoped / admin | person, application?, visibility STUDENT_VISIBLE/INTERNAL, text |
| edit-comment | автор с актуальным scope / admin | id комментария, text; видимость неизменна |
| delete-comment | автор с актуальным scope / admin | id комментария, reason; история сохраняется |
| meeting | mentor assigned / admin | person, date, topic |
| reschedule-meeting | текущий наставник / admin | id встречи, date, reason |
| complete-meeting | текущий наставник / admin | id встречи после начала, outcome до 1000, nextStep до 500; публичный итог |
| read-notification | student own | id уведомления |
| assign | admin | person, mentor из серверного справочника; максимум 6 активных |
| membership | admin | person, status, reason; EXITED требует предварительно закрыть заявки |
| opportunity | admin | id?, title, category, cost, quota, owner, description, status; availableFrom/To?, faculties[], perMemberLimit, cancelHours, noShowPolicy, questionLabel, questionRequired |
| adjust | admin | person, category, amount со знаком, reason; новая запись в ledger, старые записи не меняются |
| reconcile | admin | Пустой объект; сверка резервов/лимитов, создание сигналов |
| resolve-anomaly | admin | id, status, reason; критическое расхождение нельзя закрыть как устранённое, пока оно существует |

Текущая цена не передаётся студентом в apply: сервер читает её из версии возможности. Студент не задаёт сумму списания, произвольный personId или роль. Квота, остаток лимита и создание заявки проверяются в одной транзакции. Полный snapshot условий и ответ на дополнительный вопрос сохраняются отдельно от актуальной карточки.

Модель разрешений пилота группирует права по четырём ролям. Для промышленной реализации granular permissions из V7 и источники назначений нужно связать с корпоративным IAM/CRM. JSON-карта ролей — тестируемая точка интеграции, а не готовый интерфейс выдачи прав.
