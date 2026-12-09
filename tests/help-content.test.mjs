import assert from "node:assert/strict";
import test from "node:test";
import { getHelpResults, helpSources } from "../src/clubHelpData.js";
import { getPractice } from "../src/helpPractice.js";

const tabsByRole = {
  student: ["overview", "opportunities", "applications", "mentor", "points"],
  mentor: ["overview", "mentees", "meetings", "analytics"],
  operator: ["applications"],
  admin: [
    "overview",
    "candidates",
    "members",
    "opportunities",
    "applications",
    "points",
    "reports",
    "operations",
    "implementation",
  ],
};

test("help actions only lead to sections available to the signed-in role", () => {
  for (const [role, tabs] of Object.entries(tabsByRole)) {
    const { guides, questions } = getHelpResults(role);
    assert.ok(guides.length && questions.length, role);
    for (const guide of guides) {
      assert.ok(guide.actions.length && guide.steps.length, guide.id);
      for (const [tab, label] of guide.actions) {
        assert.ok(
          tabs.includes(tab) && label.trim(),
          `${role} / ${guide.id} / ${tab}`,
        );
      }
      if (guide.source)
        assert.equal(new URL(helpSources[guide.source].url).protocol, "https:");
    }
  }
  assert.deepEqual(getHelpResults("unknown"), { guides: [], questions: [] });
});

test("help search handles several words, Cyrillic variants and role boundaries", () => {
  assert.deepEqual(
    getHelpResults("student", "  КАРЬЕРНАЯ   консультация ").guides.map(
      (guide) => guide.id,
    ),
    ["career"],
  );
  assert.deepEqual(
    getHelpResults("mentor", "подопечного"),
    getHelpResults("mentor", "ПОДОПЁЧНОГО"),
  );
  assert.ok(getHelpResults("mentor", "подопечного").guides.length);
  assert.equal(
    getHelpResults("student", "откройте реестр кандидатов").guides.length,
    0,
  );
  assert.deepEqual(getHelpResults("operator", "абракадабра"), {
    guides: [],
    questions: [],
  });
});

test("all four roles can rehearse a service decision with explanations and distinct choices", () => {
  for (const role of Object.keys(tabsByRole)) {
    const exercises = getHelpResults(role).guides.flatMap((guide) =>
      getPractice(guide.id),
    );
    assert.ok(exercises.length >= 2, role);
    for (const question of exercises) {
      assert.equal(new Set(question.options).size, question.options.length);
      assert.ok(
        question.options.length > 1 && Number.isInteger(question.correct),
      );
      assert.ok(question.options[question.correct], question.prompt);
      assert.ok(question.feedback.trim());
    }
  }
  assert.deepEqual(getPractice("student-merch"), []);
});

test("short Russian support queries find the corresponding university workflow", () => {
  for (const [role, term, guide] of [
    ["student", "карьера", "career"],
    ["student", "стажировка", "career"],
    ["student", "неявка", "student-cancel"],
    ["student", "наставничество", "student-mentor"],
    ["admin", "обзвон", "admin-invite"],
  ]) {
    assert.ok(
      getHelpResults(role, term).guides.some(({ id }) => id === guide),
      term,
    );
  }
});
