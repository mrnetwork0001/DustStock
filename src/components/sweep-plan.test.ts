/**
 * Script-style checks for planSplit. Run with: npx tsx src/components/sweep-plan.test.ts
 * Not imported by the app. Exits with a non-zero code if any check fails.
 */
import assert from "node:assert/strict";
import { EXACT_LIMIT, planSplit, type PlanCoin } from "./sweep-plan";

let passed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const coins = (...values: (number | null)[]): PlanCoin[] =>
  values.map((valueUsd, i) => ({ mint: `m${i}`, valueUsd }));

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** Things that must hold for every plan, whatever the input. */
function invariants(input: PlanCoin[], ratio: number) {
  const plan = planSplit(input, ratio);
  const mints = Array.from(new Set(input.map((c) => c.mint)));
  // Every coin is in exactly one holding - never both, never dropped.
  assert.deepEqual([...plan.first, ...plan.second].sort(), [...mints].sort());
  assert.equal(new Set([...plan.first, ...plan.second]).size, mints.length);
  const value = new Map<string, number>();
  for (const c of input) {
    if (!value.has(c.mint)) {
      value.set(
        c.mint,
        typeof c.valueUsd === "number" && Number.isFinite(c.valueUsd) && c.valueUsd > 0
          ? c.valueUsd
          : 0
      );
    }
  }
  const sum = (list: string[]) => list.reduce((s, m) => s + (value.get(m) ?? 0), 0);
  assert.ok(near(plan.firstUsd, sum(plan.first)), "firstUsd matches its coins");
  assert.ok(near(plan.secondUsd, sum(plan.second)), "secondUsd matches its coins");
  const known = plan.firstUsd + plan.secondUsd;
  if (known > 0) {
    assert.ok(plan.actualRatioFirst != null && near(plan.actualRatioFirst, plan.firstUsd / known));
  } else {
    assert.equal(plan.actualRatioFirst, null);
  }
  // Coins without a value always go to the first holding.
  for (const m of plan.unpriced) assert.ok(plan.first.includes(m));
  const pricedCount = mints.length - plan.unpriced.length;
  if (pricedCount >= 2) {
    assert.ok(plan.second.length >= 1, "second holding gets a coin");
    assert.ok(plan.first.some((m) => !plan.unpriced.includes(m)), "first holding gets a priced coin");
  }
  // Same order as given.
  const order = new Map(mints.map((m, i) => [m, i]));
  for (const list of [plan.first, plan.second]) {
    for (let i = 1; i < list.length; i++) assert.ok(order.get(list[i - 1])! < order.get(list[i])!);
  }
  return plan;
}

/** Independent brute force: the smallest possible distance from the goal with both sides non-empty. */
function bestDistance(values: number[], ratio: number): number {
  const total = values.reduce((s, v) => s + v, 0);
  let best = Infinity;
  for (let mask = 1; mask < (1 << values.length) - 1; mask++) {
    let s = 0;
    for (let i = 0; i < values.length; i++) if (mask & (1 << i)) s += values[i];
    best = Math.min(best, Math.abs(s - total * ratio));
  }
  return best;
}

/** Small deterministic pseudo-random generator, so the test never flakes. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

check("no coins", () => {
  const p = invariants([], 0.5);
  assert.deepEqual(p, {
    first: [],
    second: [],
    firstUsd: 0,
    secondUsd: 0,
    actualRatioFirst: null,
    unpriced: [],
  });
});

check("1 coin always goes to the first holding", () => {
  for (const r of [0.5, 0.7, 0.3]) {
    const p = invariants(coins(4.2), r);
    assert.deepEqual(p.first, ["m0"]);
    assert.deepEqual(p.second, []);
    assert.equal(p.firstUsd, 4.2);
    assert.equal(p.secondUsd, 0);
    assert.equal(p.actualRatioFirst, 1);
  }
});

check("2 coins: one each, bigger one follows the bigger share", () => {
  let p = invariants(coins(3, 7), 0.5);
  assert.deepEqual([p.first, p.second], [["m1"], ["m0"]]); // tie: first gets the larger
  p = invariants(coins(3, 7), 0.7);
  assert.deepEqual([p.first, p.second], [["m1"], ["m0"]]);
  assert.ok(near(p.actualRatioFirst!, 0.7));
  p = invariants(coins(3, 7), 0.3);
  assert.deepEqual([p.first, p.second], [["m0"], ["m1"]]);
  assert.ok(near(p.actualRatioFirst!, 0.3));
});

check("many coins, 50/50 that can be hit exactly", () => {
  const p = invariants(coins(8, 7, 6, 5, 4), 0.5); // total 30 -> 15 / 15
  assert.ok(near(p.firstUsd, 15));
  assert.ok(near(p.secondUsd, 15));
  assert.equal(p.actualRatioFirst, 0.5);
});

check("many coins, 70/30 and 30/70", () => {
  const input = coins(2.5, 1.5, 3, 2, 1); // total 10
  let p = invariants(input, 0.7);
  assert.ok(near(p.firstUsd, 7));
  assert.ok(near(p.secondUsd, 3));
  p = invariants(input, 0.3);
  assert.ok(near(p.firstUsd, 3));
  assert.ok(near(p.secondUsd, 7));
});

check("all-equal values", () => {
  let p = invariants(coins(1, 1, 1, 1), 0.5);
  assert.equal(p.first.length, 2);
  assert.equal(p.second.length, 2);
  p = invariants(coins(1, 1, 1, 1, 1), 0.5); // 2.5 is impossible: tie -> first gets 3
  assert.equal(p.first.length, 3);
  assert.equal(p.second.length, 2);
  p = invariants(coins(1, 1, 1, 1, 1, 1, 1, 1, 1, 1), 0.7);
  assert.equal(p.first.length, 7);
  assert.equal(p.second.length, 3);
  p = invariants(coins(1, 1, 1, 1, 1, 1, 1, 1, 1, 1), 0.3);
  assert.equal(p.first.length, 3);
});

check("one coin dominating", () => {
  // The big coin cannot be balanced; the honest share is reported, not the requested one.
  let p = invariants(coins(100, 1, 1, 1), 0.5);
  assert.deepEqual(p.first, ["m0"]);
  assert.deepEqual(p.second, ["m1", "m2", "m3"]);
  assert.ok(near(p.actualRatioFirst!, 100 / 103));
  p = invariants(coins(100, 1, 1, 1), 0.3);
  assert.deepEqual(p.second, ["m0"]);
  assert.ok(near(p.actualRatioFirst!, 3 / 103));
  p = invariants(coins(1, 100), 0.7);
  assert.deepEqual([p.first, p.second], [["m1"], ["m0"]]);
});

check("null and unusable values go to the first holding and are not counted", () => {
  let p = invariants(coins(null, 5, 5, null), 0.5);
  assert.deepEqual(p.unpriced, ["m0", "m3"]);
  assert.deepEqual(p.first, ["m0", "m1", "m3"]);
  assert.deepEqual(p.second, ["m2"]);
  assert.equal(p.firstUsd, 5);
  assert.equal(p.secondUsd, 5);
  assert.equal(p.actualRatioFirst, 0.5);

  p = invariants(coins(null, null), 0.5); // nothing can be balanced
  assert.deepEqual(p.first, ["m0", "m1"]);
  assert.deepEqual(p.second, []);
  assert.equal(p.actualRatioFirst, null);

  p = invariants(coins(null, 3), 0.3); // one priced coin cannot be split
  assert.deepEqual(p.first, ["m0", "m1"]);
  assert.equal(p.actualRatioFirst, 1);

  p = invariants(coins(NaN, 0, -2, Infinity, 4, 6), 0.5);
  assert.deepEqual(p.unpriced, ["m0", "m1", "m2", "m3"]);
  assert.equal(p.second.length, 1);
});

check("deterministic and independent of input order", () => {
  const base = coins(0.42, 3.1, 0.07, 1.9, 2.2, 0.9, 1.9);
  const a = planSplit(base, 0.7);
  assert.deepEqual(planSplit(base, 0.7), a);
  const reversed = planSplit([...base].reverse(), 0.7);
  assert.deepEqual([...reversed.first].sort(), [...a.first].sort());
  assert.deepEqual([...reversed.second].sort(), [...a.second].sort());
});

check("a mint listed twice is only counted once", () => {
  const p = invariants([{ mint: "a", valueUsd: 2 }, { mint: "a", valueUsd: 2 }, { mint: "b", valueUsd: 2 }], 0.5);
  assert.equal(p.first.length + p.second.length, 2);
});

check("odd ratios are clamped, both holdings still get a coin", () => {
  for (const r of [0, 1, -3, 9, NaN]) invariants(coins(1, 2, 3), r);
  const big = coins(...Array.from({ length: EXACT_LIMIT + 5 }, (_, i) => i + 1));
  for (const r of [0, 1]) invariants(big, r);
});

check(`up to ${EXACT_LIMIT} coins the result is the best possible (random, vs brute force)`, () => {
  const rand = rng(7);
  for (let round = 0; round < 300; round++) {
    const n = 2 + Math.floor(rand() * 9); // 2..10
    const values = Array.from({ length: n }, () => Math.round(rand() * 500 + 1) / 100);
    for (const r of [0.5, 0.7, 0.3]) {
      const p = invariants(coins(...values), r);
      const total = values.reduce((s, v) => s + v, 0);
      const got = Math.abs(p.firstUsd - total * r);
      assert.ok(got <= bestDistance(values, r) + 1e-9, `n=${n} r=${r}`);
    }
  }
  // And once right at the limit.
  const values = Array.from({ length: EXACT_LIMIT }, () => Math.round(rand() * 500 + 1) / 100);
  const p = invariants(coins(...values), 0.7);
  const total = values.reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(p.firstUsd - total * 0.7) <= bestDistance(values, 0.7) + 1e-9);
});

check("more coins than the exact limit still lands close", () => {
  const rand = rng(99);
  for (let round = 0; round < 60; round++) {
    const n = EXACT_LIMIT + 1 + Math.floor(rand() * 40);
    const values = Array.from({ length: n }, () => Math.round(rand() * 500 + 1) / 100);
    for (const r of [0.5, 0.7, 0.3]) {
      const p = invariants(coins(...values), r);
      // Never further off than half the largest coin (moving one coin would fix anything worse).
      const total = values.reduce((s, v) => s + v, 0);
      assert.ok(Math.abs(p.firstUsd - total * r) <= Math.max(...values) / 2 + 1e-9, `n=${n} r=${r}`);
    }
  }
  // All equal, 20 coins, 70/30 -> 14 and 6.
  const p = invariants(coins(...Array.from({ length: 20 }, () => 1)), 0.7);
  assert.equal(p.first.length, 14);
});

console.log(process.exitCode ? "\nSome checks failed." : `\nAll ${passed} checks passed.`);
