export const DB_KEY = "liderMP:rc3:db";
export const ROLE_KEY = "liderMP:rc3:role";
let inMemory = false;
const fallback = new Map();

export function readState(key) {
  if (!inMemory) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      inMemory = true;
    }
  }
  return fallback.get(key) ?? null;
}

export function writeState(key, value) {
  if (value == null) fallback.delete(key);
  else fallback.set(key, value);
  if (!inMemory) {
    try {
      if (value == null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch {
      // Private browsing or a full storage quota: never send data elsewhere.
      inMemory = true;
      try {
        sessionStorage.removeItem(DB_KEY);
        sessionStorage.removeItem(ROLE_KEY);
      } catch {
        /* Browser storage is disabled. */
      }
    }
  }
}

export function resetExample() {
  if (
    !window.confirm(
      "Удалить тестовые изменения в этой вкладке и начать заново?",
    )
  )
    return;
  writeState(DB_KEY, null);
  writeState(ROLE_KEY, null);
  history.replaceState(null, "", location.pathname);
  location.reload();
}
