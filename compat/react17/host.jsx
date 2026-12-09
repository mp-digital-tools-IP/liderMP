import React from "react";
import ReactDOM from "react-dom";
import EmbeddedClub from "../../dist/module/club.mjs";

function Host() {
  const [expired, setExpired] = React.useState(false);
  return (
    <main>
      <h1>Проверочная оболочка React {React.version}</h1>
      {expired && <p>Проверочная сессия завершена</p>}
      <EmbeddedClub
        getAccessToken={async () => (await fetch("/qa-session")).text()}
        apiBase="/api/club"
        onSessionExpired={() => setExpired(true)}
      />
    </main>
  );
}
ReactDOM.render(<Host />, document.getElementById("root"));
