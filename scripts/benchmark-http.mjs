import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { writeFileSync } from "node:fs";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createApp } from "../server/app.mjs";
import { CATEGORIES, openStore } from "../server/store.mjs";

// Local acceptance traffic with synthetic identities, no outbound network.
const db = openStore();
const people = 700,
  lanes = 20,
  readsPerLane = 10;
const bindings = {};
const issuer = "https://local-fixture.example";
const audience = "club-benchmark";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const jwk = await exportJWK(publicKey);
db.exec("BEGIN");
const add = db.prepare(
  "INSERT INTO people VALUES(?,?,?,'T',90,90,90,0,1,'ACTIVE',NULL,'test')",
);
const entry = db.prepare(
  "INSERT INTO ledger VALUES(?,?,?,'INITIAL',?,0,0,NULL,'test','test','2026-12-01')",
);
for (let n = 0; n < people; n++) {
  const id = "person-" + n;
  add.run(id, "Участник " + n, "Тестовый факультет");
  bindings[id] = { personId: id, role: "student", scope: [] };
  for (const [category, { limit }] of Object.entries(CATEGORIES))
    entry.run(id + "-" + category, id, category, limit);
}
db.exec("COMMIT");
const { server } = createApp({
  db,
  mode: "production",
  origin: "https://local-fixture.example",
  issuer,
  audience,
  jwks: issuer + "/jwks",
  roleBindings: bindings,
  keyResolver: createLocalJWKSet({ keys: [jwk] }),
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port + "/api/snapshot";
const samples = [];
try {
  const tokens = await Promise.all(
    Array.from({ length: lanes }, (_, n) =>
      new SignJWT({})
        .setProtectedHeader({ alg: "RS256" })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject("person-" + n)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey),
    ),
  );
  const start = performance.now();
  await Promise.all(
    tokens.map(async (token, n) => {
      for (let i = 0; i < readsPerLane; i++) {
        const requestStart = performance.now();
        const response = await fetch(url, {
          headers: { Authorization: "Bearer " + token },
        });
        const view = await response.json();
        if (
          response.status !== 200 ||
          view.people.length !== 1 ||
          view.people[0].id !== "person-" + n ||
          view.ledger.length !== 5
        )
          throw Error("Unexpected snapshot in lane " + n);
        samples.push(performance.now() - requestStart);
      }
    }),
  );
  const elapsedMs = Math.round(performance.now() - start);
  samples.sort((a, b) => a - b);
  const percentile = (n) =>
    Math.round(samples[Math.ceil(n * samples.length) - 1]);
  const report = {
    checkedAt: new Date().toISOString(),
    node: process.version,
    platform: process.platform,
    people,
    httpRequests: samples.length,
    concurrentSessions: lanes,
    elapsedMs,
    p50ms: percentile(0.5),
    p95ms: percentile(0.95),
    maxMs: percentile(1),
    failures: 0,
    scope:
      "loopback HTTP GET with local signed JWT, 5 ledger entries per synthetic student, in-memory SQLite, one process, no CRM or external network",
  };
  writeFileSync(
    "qa/traffic-sample.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
} finally {
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
  db.close();
}
