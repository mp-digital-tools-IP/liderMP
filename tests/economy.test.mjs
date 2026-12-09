import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateEconomy } from "../src/economy.js";

test("annual total includes all five cost categories once", () => {
  const result = calculateEconomy({
    participants: 12,
    dpoRate: 25,
    dpoCost: 1000,
    merchRate: 50,
    merchCost: 200,
    mentorHours: 2,
    hourCost: 500,
    digital: 1500,
    other: 300,
  });
  assert.equal(result.dpo, 3000);
  assert.equal(result.merch, 1200);
  assert.equal(result.mentor, 3000);
  assert.equal(result.total, 9000);
});
test("700 students require 140 target mentors, 117 minimum; zero retains fixed costs", () => {
  const e = {
    participants: 700,
    dpoRate: 50,
    dpoCost: 12000,
    merchRate: 70,
    merchCost: 2500,
    mentorHours: 18,
    hourCost: 700,
    digital: 600000,
    other: 300000,
  };
  const r = calculateEconomy(e);
  assert.equal(r.n, 140);
  assert.equal(r.minimum, 117);
  assert.equal(r.total, 8089000);
  assert.equal(calculateEconomy({ ...e, participants: 0 }).total, 900000);
});
