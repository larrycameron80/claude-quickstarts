import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeededStore } from "../src/demo/seed";
import { economics } from "../src/metrics/economics";

test("computes LTV, CAC and LTV:CAC from the log", () => {
  const store = buildSeededStore();
  const e = economics(store);
  // 2 customers won; revenue 1,930,000 minor; spend 68,000 minor.
  assert.equal(e.customersWon, 2);
  assert.equal(e.totalRevenueMinor, 1_930_000);
  assert.equal(e.arpuMinor, 965_000);
  assert.equal(e.cacMinor, 34_000); // 68,000 / 2
  // LTV = revenue*0.7 / 2 = 1,351,000 / 2 = 675,500.
  assert.equal(e.ltvMinor, 675_500);
  assert.ok(e.ltvCacRatio > 3, "healthy funnel benchmark");
});

test("gross margin assumption is honored and stated", () => {
  const store = buildSeededStore();
  const e = economics(store, { grossMarginRate: 0.5 });
  assert.equal(e.grossProfitMinor, 965_000); // 1,930,000 * 0.5
  assert.ok(e.methodology.some((m) => m.includes("0.5")));
});

test("cohorts sum to the identified population", () => {
  const store = buildSeededStore();
  const e = economics(store);
  const totalIdentified = e.cohorts.reduce((n, c) => n + c.identified, 0);
  assert.equal(totalIdentified, store.byType("ContactIdentified").length);
});
