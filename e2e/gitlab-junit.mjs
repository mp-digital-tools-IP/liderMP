import { relative } from "node:path";
import { stripVTControlCharacters } from "node:util";

// GitLab expects testcases under a testsuite. Playwright error messages may
// contain ANSI escapes that an XML 1.0 parser cannot read, even in a CDATA block.
function xml(value) {
  return stripVTControlCharacters(String(value ?? ""))
    .replace(
      /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,
      "",
    )
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export default async function* gitlabJUnit(events) {
  const suites = new Map();
  for await (const { type, data } of events) {
    if (
      !["test:pass", "test:fail"].includes(type) ||
      data.details?.type === "suite"
    )
      continue;
    const file = data.file
      ? relative(process.cwd(), data.file).replaceAll("\\", "/")
      : "node:test";
    const suite = suites.get(file) || {
      cases: [],
      failures: 0,
      skipped: 0,
      time: 0,
    };
    const seconds = Number(data.details?.duration_ms || 0) / 1000;
    suite.time += seconds;
    let result = "";
    if (data.skip || data.todo) {
      suite.skipped++;
      result = '<skipped message="' + xml(data.skip || data.todo) + '"/>';
    } else if (type === "test:fail") {
      suite.failures++;
      const error = data.details?.error;
      const cause = error?.cause || error;
      result =
        '<failure message="' +
        xml(cause?.message || "Test failed") +
        '">' +
        xml(cause?.stack || cause?.message || cause || "") +
        "</failure>";
    }
    suite.cases.push(
      '<testcase name="' +
        xml(data.name) +
        '" classname="' +
        xml(file) +
        '" file="' +
        xml(file) +
        '" time="' +
        seconds.toFixed(3) +
        '">' +
        result +
        "</testcase>",
    );
    suites.set(file, suite);
  }
  yield '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n';
  for (const [file, suite] of suites) {
    yield (
      '<testsuite name="' +
      xml(file) +
      '" tests="' +
      suite.cases.length +
      '" failures="' +
      suite.failures +
      '" skipped="' +
      suite.skipped +
      '" errors="0" time="' +
      suite.time.toFixed(3) +
      '">\n' +
      suite.cases.join("\n") +
      "\n</testsuite>\n"
    );
  }
  yield "</testsuites>\n";
}
