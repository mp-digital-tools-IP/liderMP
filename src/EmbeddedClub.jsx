import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClubApp } from "./App.jsx";
import { api } from "./shared.jsx";
import { configureTransport } from "./session.js";
import css from "./styles.css?inline";
// Import in the existing LK route. Use the same React runtime as the host.
export default function EmbeddedClub({ sessionKey, ...props }) {
  return <ClubSession key={sessionKey} {...props} />;
}

function ClubSession({ getAccessToken, apiBase = "/api", onSessionExpired }) {
  const host = useRef(null);
  const generation = useRef(0);
  const [root, setRoot] = useState(null),
    [data, setData] = useState(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  configureTransport({ apiBase, getAccessToken });
  async function refresh() {
    const request = ++generation.current;
    try {
      const next = await api("/snapshot");
      if (request !== generation.current) return;
      setData(next);
      setMessage("");
    } catch (e) {
      if (request !== generation.current) return;
      setMessage(e.message);
      if (e.status === 401 || e.status === 403) {
        setData(null);
        onSessionExpired?.(e);
      }
      throw e;
    }
  }
  useEffect(() => {
    const shadow =
      host.current.shadowRoot || host.current.attachShadow({ mode: "open" });
    setRoot(shadow);
    refresh().catch(() => {});
    return () => {
      generation.current++;
    };
  }, []);
  return (
    <div ref={host}>
      {root &&
        createPortal(
          <>
            <style>{css.replace(":root", ":host")}</style>
            <div className="club-embedded">
              {message && (
                <div className="notice" role="status">
                  {message}
                </div>
              )}
              {data ? (
                <ClubApp
                  {...{ data, refresh, busy, setBusy }}
                  embedded
                  notify={(text) => setMessage(text)}
                  onLogout={onSessionExpired}
                />
              ) : (
                <section className="panel" role="status">
                  {message || "Загружаем Клуб лидеров…"}
                  {message && (
                    <button
                      className="secondary"
                      onClick={() => refresh().catch(() => {})}
                    >
                      Повторить загрузку
                    </button>
                  )}
                </section>
              )}
            </div>
          </>,
          root,
        )}
    </div>
  );
}
