import { authorizedFetch } from "./session.js";
export async function api(path, options = {}) {
  const res = await authorizedFetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw Object.assign(Error(b.error || "Сервис временно недоступен"), {
      status: res.status,
    });
  }
  return res.json();
}
const uncertainCommands = new Map();
export async function execute(action, data) {
  const signature = JSON.stringify([action, data]);
  const key = uncertainCommands.get(signature) || crypto.randomUUID();
  uncertainCommands.set(signature, key);
  const options = {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify(data),
  };
  try {
    let result;
    try {
      result = await api("/commands/" + action, options);
    } catch (error) {
      if (error.status) throw error;
      result = await api("/commands/" + action, options);
    }
    uncertainCommands.delete(signature);
    return result;
  } catch (error) {
    if (error.status && error.status < 500) uncertainCommands.delete(signature);
    if (!error.status)
      throw Error(
        "Связь прервалась. Обновите данные перед повтором; повтор команды использует прежний ключ.",
      );
    throw error;
  }
}
