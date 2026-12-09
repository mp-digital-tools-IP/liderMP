import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import gitlabJUnit from "../e2e/gitlab-junit.mjs";

test("GitLab report groups cases and preserves readable browser failures as XML", async () => {
  const file = resolve("e2e/synthetic.test.mjs");
  const cases = [
    {
      type: "test:pass",
      data: { file, name: "Открыто", details: { duration_ms: 10 } },
    },
    {
      type: "test:fail",
      data: {
        file,
        name: "Шаг <2>",
        details: {
          duration_ms: 20,
          error: {
            cause: { message: "\u001b[31mНет\u001b[0m ответа & времени\u0001" },
          },
        },
      },
    },
    {
      type: "test:pass",
      data: {
        file,
        name: "Дополнительная роль",
        skip: "Нет данных",
        details: {},
      },
    },
  ];
  let report = "";
  for await (const chunk of gitlabJUnit(cases)) report += chunk;
  assert.match(
    report,
    /<testsuites>\s*<testsuite name="e2e\/synthetic.test.mjs" tests="3" failures="1" skipped="1"/,
  );
  assert.match(report, /name="Шаг &lt;2&gt;"/);
  assert.match(report, /<failure message="Нет ответа &amp; времени">/);
  assert.ok(!report.includes("\u001b") && !report.includes("\u0001"));
  assert.ok(!report.includes(process.cwd()));
  assert.match(report, /<skipped message="Нет данных"\/>/);
});
