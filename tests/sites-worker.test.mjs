import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import worker from "../worker/index.js";

test("serves existing static assets without a fallback", async () => {
  const calls = [];
  const response = await worker.fetch(
    new Request("https://example.test/assets/app.js"),
    {
      ASSETS: {
        fetch: async (request) => {
          calls.push(new URL(request.url).pathname);
          return new Response("asset", { status: 200 });
        },
      },
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["/assets/app.js"]);
});

test("falls back to index.html for an unknown app route", async () => {
  const calls = [];
  const response = await worker.fetch(
    new Request("https://example.test/flow/step-two?source=share", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async (request) => {
          const url = new URL(request.url);
          calls.push(url.pathname + url.search);
          return new Response(
            url.pathname === "/index.html" ? "app" : "missing",
            {
              status: url.pathname === "/index.html" ? 200 : 404,
            },
          );
        },
      },
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["/flow/step-two?source=share", "/index.html"]);
});

test("does not turn missing API or write requests into the app shell", async () => {
  for (const request of [
    new Request("https://example.test/api/missing", {
      headers: { accept: "application/json" },
    }),
    new Request("https://example.test/flow", {
      method: "POST",
      headers: { accept: "text/html" },
    }),
  ]) {
    let calls = 0;
    const response = await worker.fetch(request, {
      ASSETS: {
        fetch: async () => {
          calls += 1;
          return new Response("missing", { status: 404 });
        },
      },
    });

    assert.equal(response.status, 404);
    assert.equal(calls, 1);
  }
});

test("emits the files required by Sites packaging", async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), "club-sites-build-"));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const files = [
    "scripts/prepare-sites-build.mjs",
    "worker/index.js",
    ".openai/hosting.json",
  ];
  for (const file of files) {
    await mkdir(dirname(join(fixture, file)), { recursive: true });
    await copyFile(new URL(`../${file}`, import.meta.url), join(fixture, file));
  }
  await mkdir(join(fixture, "dist/client"), { recursive: true });
  await writeFile(join(fixture, "dist/client/index.html"), "<!doctype html>");
  const result = spawnSync(process.execPath, [files[0]], {
    cwd: fixture,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  for (const [source, built] of [
    ["worker/index.js", "dist/server/index.js"],
    [".openai/hosting.json", "dist/.openai/hosting.json"],
  ]) {
    assert.deepEqual(
      await readFile(join(fixture, built)),
      await readFile(join(fixture, source)),
    );
  }
});
