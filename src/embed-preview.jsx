import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import EmbeddedClub from "./EmbeddedClub.jsx";
import { api } from "./shared.jsx";
import { setCsrf } from "./session.js";
function Host() {
  const [ready, setReady] = useState(false),
    [error, setError] = useState("");
  async function login(role) {
    try {
      const session = await api("/demo/login", {
        method: "POST",
        body: JSON.stringify({ role }),
      });
      setCsrf(session.csrf);
      setReady(true);
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <>
      <header className="host-bar">
        <div>
          <h1>Тестовая оболочка личного кабинета</h1>
          <p>Этот заголовок и кнопка должны сохранять своё оформление.</p>
        </div>
        <button
          onClick={() => {
            setReady(false);
            setError("");
          }}
        >
          Сменить тестовую роль
        </button>
      </header>
      {ready ? (
        <section className="host-mount">
          <EmbeddedClub
            getAccessToken={() => null}
            onSessionExpired={(e) => setError(e?.message || "Сессия истекла")}
          />
        </section>
      ) : (
        <section className="host-login">
          <h2>Проверка встройки на синтетических данных</h2>
          <p>В промышленном режиме демонстрационный вход отключён.</p>
          {["student", "mentor", "operator", "admin"].map((r) => (
            <button key={r} onClick={() => login(r)}>
              {r}
            </button>
          ))}
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<Host />);
