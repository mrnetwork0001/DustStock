/**
 * Splitting a sweep between two holdings.
 *
 * A coin is never cut in two: every coin is still sold in ONE trade, exactly as in a normal
 * sweep. A "split" only decides which of the two holdings each whole coin goes into, so that
 * the dollar totals land as close as whole coins allow to the share that was asked for.
 *
 * Pure and deterministic: no React, no network, no clock, no randomness. The same coins (in
 * any order) and the same ratio always give the same answer.
 */

export interface PlanCoin {
  mint: string;
  /** What the coin is worth today in dollars. null (or not a positive number) = unknown. */
  valueUsd: number | null;
}

export interface SplitPlan {
  /** Mints going into the first holding, in the order the coins were given */
  first: string[];
  /** Mints going into the second holding, in the order the coins were given */
  second: string[];
  /** Known dollar value going into each holding (coins without a value add nothing) */
  firstUsd: number;
  secondUsd: number;
  /**
   * The share of the known value that really goes into the first holding, 0..1.
   * null when no coin has a known value, so there is no honest share to report.
   */
  actualRatioFirst: number | null;
  /** Coins whose value is unknown. They are always put in the first holding (see below). */
  unpriced: string[];
}

/** Up to this many priced coins every possible assignment is tried, so the answer is the best one. */
export const EXACT_LIMIT = 16;

const EPS = 1e-9;

function hasValue(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}

function clampRatio(r: number): number {
  if (!Number.isFinite(r)) return 0.5;
  return Math.min(1, Math.max(0, r));
}

/**
 * Decide which coins go into the first holding and which into the second.
 *
 * Rules, in order:
 * 1. Coins without a known value (null, NaN, zero or negative) cannot be balanced, because
 *    nobody knows what they add. They ALL go into the first holding - the user's main choice -
 *    and are left out of firstUsd / secondUsd / actualRatioFirst. They are listed in `unpriced`
 *    so the screen can say so.
 * 2. One priced coin cannot be split: it goes into the first holding, whatever the ratio.
 * 3. With two or more priced coins, both holdings get at least one coin, and the assignment
 *    with the first holding's dollar share closest to `ratioFirst` wins. On an exact tie the
 *    first holding gets the larger amount.
 * 4. Up to EXACT_LIMIT priced coins every assignment is checked (the result is optimal).
 *    Beyond that, coins are dealt largest first to whichever holding is furthest below its
 *    share, then single moves and one-for-one swaps are applied while they improve the result.
 *
 * A mint listed twice is only counted once (the first time it appears).
 */
export function planSplit(coins: PlanCoin[], ratioFirst: number): SplitPlan {
  const ratio = clampRatio(ratioFirst);

  const seen = new Set<string>();
  const unique: PlanCoin[] = [];
  for (const c of coins) {
    if (seen.has(c.mint)) continue;
    seen.add(c.mint);
    unique.push(c);
  }

  const unpriced: string[] = [];
  const priced: { mint: string; value: number }[] = [];
  for (const c of unique) {
    if (hasValue(c.valueUsd)) priced.push({ mint: c.mint, value: c.valueUsd });
    else unpriced.push(c.mint);
  }

  // A fixed order (largest first, then by mint) makes the answer independent of input order.
  const sorted = [...priced].sort(
    (a, b) => b.value - a.value || (a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0)
  );
  const n = sorted.length;
  const total = sorted.reduce((s, c) => s + c.value, 0);
  const goal = total * ratio;

  /** inFirst[i] is true when sorted[i] goes into the first holding */
  let inFirst: boolean[];
  if (n === 0) {
    inFirst = [];
  } else if (n === 1) {
    inFirst = [true];
  } else if (n <= EXACT_LIMIT) {
    inFirst = exact(sorted.map((c) => c.value), goal);
  } else {
    inFirst = approximate(sorted.map((c) => c.value), goal, ratio);
  }

  const toFirst = new Set<string>(unpriced);
  sorted.forEach((c, i) => {
    if (inFirst[i]) toFirst.add(c.mint);
  });

  const first: string[] = [];
  const second: string[] = [];
  let firstUsd = 0;
  let secondUsd = 0;
  for (const c of unique) {
    const value = hasValue(c.valueUsd) ? c.valueUsd : 0;
    if (toFirst.has(c.mint)) {
      first.push(c.mint);
      firstUsd += value;
    } else {
      second.push(c.mint);
      secondUsd += value;
    }
  }
  const known = firstUsd + secondUsd;
  return {
    first,
    second,
    firstUsd,
    secondUsd,
    actualRatioFirst: known > 0 ? firstUsd / known : null,
    unpriced,
  };
}

/** Is candidate (sum a) a better first-holding total than the best so far (sum b)? */
function better(a: number, b: number, goal: number): boolean {
  const da = Math.abs(a - goal);
  const db = Math.abs(b - goal);
  if (da < db - EPS) return true;
  if (da > db + EPS) return false;
  // Equally close: the first holding gets the larger amount.
  return a > b + EPS;
}

/** Try every assignment that leaves a coin on both sides. values.length is 2..EXACT_LIMIT. */
function exact(values: number[], goal: number): boolean[] {
  const n = values.length;
  const size = 1 << n;
  const full = size - 1;
  const sums = new Float64Array(size);
  let bestMask = -1;
  let bestSum = 0;
  for (let mask = 1; mask < full; mask++) {
    const low = mask & -mask;
    const sum = sums[mask ^ low] + values[31 - Math.clz32(low)];
    sums[mask] = sum;
    // Masks are visited in increasing order, so among equals the lowest mask is kept.
    if (bestMask < 0 || better(sum, bestSum, goal)) {
      bestMask = mask;
      bestSum = sum;
    }
  }
  return values.map((_, i) => (bestMask & (1 << i)) !== 0);
}

/** Largest-first dealing plus improving moves, for more coins than can be tried exhaustively. */
function approximate(values: number[], goal: number, ratio: number): boolean[] {
  const n = values.length;
  const inFirst: boolean[] = new Array(n).fill(false);
  let firstSum = 0;
  let secondSum = 0;
  for (let i = 0; i < n; i++) {
    // Give the coin to the holding that is furthest below its share of what has been dealt.
    const dealt = firstSum + secondSum + values[i];
    const firstGap = dealt * ratio - firstSum;
    const secondGap = dealt * (1 - ratio) - secondSum;
    if (firstGap >= secondGap) {
      inFirst[i] = true;
      firstSum += values[i];
    } else {
      secondSum += values[i];
    }
  }

  let firstCount = inFirst.filter(Boolean).length;
  // Each accepted change strictly improves the result, so this always stops; the cap is a backstop.
  for (let pass = 0; pass < 200; pass++) {
    let bestGain = EPS;
    let move: { a: number; b: number } | null = null;
    const now = Math.abs(firstSum - goal);
    for (let i = 0; i < n; i++) {
      // Move one coin across, as long as its old side keeps at least one coin.
      const count = inFirst[i] ? firstCount : n - firstCount;
      if (count > 1) {
        const next = inFirst[i] ? firstSum - values[i] : firstSum + values[i];
        const gain = now - Math.abs(next - goal);
        if (gain > bestGain) {
          bestGain = gain;
          move = { a: i, b: -1 };
        }
      }
      // Swap one coin from each side.
      if (!inFirst[i]) continue;
      for (let j = 0; j < n; j++) {
        if (inFirst[j]) continue;
        const next = firstSum - values[i] + values[j];
        const gain = now - Math.abs(next - goal);
        if (gain > bestGain) {
          bestGain = gain;
          move = { a: i, b: j };
        }
      }
    }
    if (!move) break;
    for (const k of [move.a, move.b]) {
      if (k < 0) continue;
      if (inFirst[k]) {
        inFirst[k] = false;
        firstSum -= values[k];
        firstCount -= 1;
      } else {
        inFirst[k] = true;
        firstSum += values[k];
        firstCount += 1;
      }
    }
  }

  // Both holdings must get a coin. (Dealing always fills both for the offered ratios; this
  // covers extreme ratios such as 0 or 1.)
  if (firstCount === 0) inFirst[n - 1] = true;
  else if (firstCount === n) inFirst[n - 1] = false;
  return inFirst;
}
