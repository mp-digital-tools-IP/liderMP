import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } from "jose";
import { createApp } from "../server/index.mjs";
import {
  openStore,
  seed,
  dateTime,
  command,
  mutate,
  snapshot,
} from "../server/store.mjs";
test("Moscow slots require explicit zone and normalize to UTC", () => {
  assert.equal(
    dateTime("2027-01-15T12:00:00+03:00"),
    "2027-01-15T09:00:00.000Z",
  );
  assert.throws(() => dateTime("2027-01-15T12:00"), /пояс/);
  assert.throws(() => dateTime("2027-02-31T12:00:00+03:00"), /дата/);
  assert.throws(() => dateTime("2027-01-15T24:00:00+03:00"), /дата/);
  assert.equal(
    dateTime("2028-02-29T12:00:00+03:00"),
    "2028-02-29T09:00:00.000Z",
  );
});
test("JWT identity validates signature, audience, issuer, expiry and server binding", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test";
  const db = openStore();
  seed(db);
  const { server } = createApp({
    db,
    mode: "production",
    origin: "https://lk.example.test",
    issuer: "https://identity.example.test",
    audience: "club",
    jwks: "https://identity.example.test/jwks",
    roleBindings: {
      "subject-1": { personId: "student-1", role: "student", scope: [] },
    },
    keyResolver: createLocalJWKSet({ keys: [jwk] }),
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function token(opts = {}) {
    return new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setIssuedAt()
      .setIssuer(opts.issuer || "https://identity.example.test")
      .setAudience(opts.audience || "club")
      .setSubject(opts.subject || "subject-1")
      .setExpirationTime(opts.expiry || "5m")
      .sign(privateKey);
  }
  try {
    let res = await fetch(base + "/api/session", {
      headers: { authorization: "Bearer " + (await token()) },
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).user.id, "student-1");
    for (const opts of [
      { audience: "evil" },
      { issuer: "https://evil.example" },
      { expiry: "-1m" },
    ])
      assert.equal(
        (
          await fetch(base + "/api/session", {
            headers: { authorization: "Bearer " + (await token(opts)) },
          })
        ).status,
        401,
      );
    assert.equal(
      (
        await fetch(base + "/api/session", {
          headers: {
            authorization: "Bearer " + (await token({ subject: "unbound" })),
          },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(base + "/api/demo/login", {
          method: "POST",
          headers: {
            origin: "https://lk.example.test",
            "content-type": "application/json",
          },
          body: '{"role":"admin"}',
        })
      ).status,
      404,
    );
  } finally {
    await new Promise((r) => server.close(r));
    db.close();
  }
});
test("bulk returns per-item error for missing person without rolling back valid invitations", () => {
  const db = openStore();
  seed(db);
  const u = { id: "admin-1", role: "admin", scope: [] };
  const r = command(db, u, "bulk-test-key", {}, () =>
    mutate(db, u, "offer", { people: ["student-3", "missing"] }),
  );
  assert.equal(r.items[0].status, "SUCCESS");
  assert.equal(r.items[1].status, "ERROR");
  assert.equal(
    db.prepare("SELECT status FROM people WHERE id='student-3'").get().status,
    "OFFERED",
  );
  db.close();
});
test("former mentor loses member/comment access after reassignment", () => {
  const db = openStore();
  seed(db);
  const mentor = { id: "mentor-1", role: "mentor", scope: [] };
  command(db, mentor, "comment-key", {}, () =>
    mutate(db, mentor, "comment", {
      person: "student-2",
      visibility: "INTERNAL",
      text: "private",
    }),
  );
  db.prepare("UPDATE people SET mentor='mentor-2' WHERE id='student-2'").run();
  assert.equal(snapshot(db, mentor).comments.length, 0);
  assert.equal(
    snapshot(db, mentor).people.some((p) => p.id === "student-2"),
    false,
  );
  assert.equal(
    snapshot(db, { ...mentor, id: "mentor-2" }).people.find(
      (p) => p.id === "student-2",
    ).math,
    undefined,
  );
  db.close();
});
