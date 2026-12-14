/**
 * Pure maths and wording for the two "insight" lines (WalletHealth, SevenDayWhatIf).
 * No React, no network. Every figure is derived from real counts or from the price history
 * already loaded on a StockMarketItem; when the data cannot support a claim, the answer is null.
 */

/* ------------------------------------------------------------------ */
/* Past-move "what if"                                                 */
/* ------------------------------------------------------------------ */

/**
 * `StockMarketItem.sparkline` (see toDailySparkline in src/lib/coingecko.ts) is CoinGecko's
 * hourly 7-day price series for the TOKEN itself (e.g. the NVIDIA xStock coin, not the share on
 * the stock exchange), reduced to 7 values: the closing value of each of the 7 days, oldest first.
 * The first value is therefore the END of day one, so first-to-last covers 6 days, not 7.
 */
export const WHAT_IF_POINTS = 7;
export const WHAT_IF_SPAN_DAYS = WHAT_IF_POINTS - 1;

export interface WhatIfResult {
  /** Percent move of the holding from the first to the last point, e.g. 3.4 or -2.1 */
  pct: number;
  /** The dollar value put in at the first point (the input value) */
  thenUsd: number;
  /** What that would be worth at the last point */
  nowUsd: number;
  /** nowUsd - thenUsd; negative for a loss */
  deltaUsd: number;
  /** Real distance between the first and last point, in days */
  spanDays: number;
}

function isPositive(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

/**
 * Applies a holding's past move (first point to last point of its sparkline) to a dollar value.
 * Returns null unless the series is exactly the 7 daily points the server produces: a shorter
 * series has an unknown time span, so no "past N days" claim can honestly be made from it.
 */
export function sevenDayWhatIf(
  valueUsd: number | null | undefined,
  sparkline: readonly number[] | null | undefined
): WhatIfResult | null {
  if (!isPositive(valueUsd)) return null;
  if (!Array.isArray(sparkline) || sparkline.length !== WHAT_IF_POINTS) return null;
  if (!sparkline.every(isPositive)) return null;
  const first = sparkline[0];
  const last = sparkline[sparkline.length - 1];
  const ratio = last / first;
  if (!Number.isFinite(ratio)) return null;
  const nowUsd = valueUsd * ratio;
  return {
    pct: (ratio - 1) * 100,
    thenUsd: valueUsd,
    nowUsd,
    deltaUsd: nowUsd - valueUsd,
    spanDays: WHAT_IF_SPAN_DAYS,
  };
}

export interface WhatIfPart {
  name: string;
  valueUsd: number | null;
  sparkline: readonly number[] | null;
}

/**
 * One combined result for a sweep split across one or more holdings. Null if there are no parts
 * or if ANY part lacks usable data (a half-known total would be a made-up number).
 */
export function combineWhatIf(parts: readonly WhatIfPart[] | null | undefined): WhatIfResult | null {
  if (!Array.isArray(parts) || parts.length === 0) return null;
  let thenUsd = 0;
  let nowUsd = 0;
  for (const part of parts) {
    const one = sevenDayWhatIf(part.valueUsd, part.sparkline);
    if (!one) return null;
    thenUsd += one.thenUsd;
    nowUsd += one.nowUsd;
  }
  if (!isPositive(thenUsd) || !Number.isFinite(nowUsd)) return null;
  return {
    pct: (nowUsd / thenUsd - 1) * 100,
    thenUsd,
    nowUsd,
    deltaUsd: nowUsd - thenUsd,
    spanDays: WHAT_IF_SPAN_DAYS,
  };
}

/* ------------------------------------------------------------------ */
/* Wallet health                                                       */
/* ------------------------------------------------------------------ */

export type HealthGroup = "dead" | "core" | "sweepable";

export interface WalletHealthInput {
  total: number;
  sweepable: number;
  /** Combined value of the sweepable coins; null when it is not known */
  sweepableUsd: number | null;
  dead: number;
  core: number;
}

export interface HealthClause {
  group: HealthGroup;
  /** Real count for this group */
  count: number;
  /** When true the count is shown as a number before `text`; otherwise `text` stands alone */
  showCount: boolean;
  /** e.g. "are worth nothing right now" or "All of them are worth nothing right now" */
  text: string;
  /** e.g. "$4.12" for the sweepable group; shown in brackets after the text */
  amount: string | null;
}

export interface WalletHealthSummary {
  total: number;
  /** e.g. "coins in this wallet." (the total is shown before it) or the whole empty-wallet line */
  lead: string;
  clauses: HealthClause[];
  /** Extra closing sentence, e.g. "Nothing is worth sweeping right now." */
  tail: string | null;
  /** The whole thing as one plain string (for screen readers and tests) */
  sentence: string;
}

function count(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

const CLAUSE_TEXT: Record<HealthGroup, { one: string; many: string; only: string; all: string }> = {
  dead: {
    one: "is worth nothing right now",
    many: "are worth nothing right now",
    only: "It is worth nothing right now",
    all: "All of them are worth nothing right now",
  },
  core: {
    one: "is one of your main holdings",
    many: "are your main holdings",
    only: "It is a main holding and is left untouched",
    all: "All of them are your main holdings and are left untouched",
  },
  sweepable: {
    one: "is worth sweeping",
    many: "are worth sweeping",
    only: "It is worth sweeping",
    all: "All of them are worth sweeping",
  },
};

/**
 * Plain-English wallet summary built only from real counts. `formatUsd` is passed in so this
 * file stays free of display helpers (and testable on its own).
 */
export function walletHealthSummary(
  input: WalletHealthInput,
  formatUsd: (n: number) => string
): WalletHealthSummary {
  const groups: Record<HealthGroup, number> = {
    dead: count(input.dead),
    core: count(input.core),
    sweepable: count(input.sweepable),
  };
  const grouped = groups.dead + groups.core + groups.sweepable;
  // Never show a total smaller than the groups it is made of.
  const total = Math.max(count(input.total), grouped);

  if (total === 0) {
    const lead = "No coins found in this wallet.";
    return { total, lead, clauses: [], tail: null, sentence: lead };
  }

  const amount =
    groups.sweepable > 0 && isPositive(input.sweepableUsd) ? formatUsd(input.sweepableUsd) : null;
  const order: HealthGroup[] = ["dead", "core", "sweepable"];
  const present = order.filter((g) => groups[g] > 0);
  const lead = `${total === 1 ? "coin" : "coins"} in this wallet.`;

  const clauses: HealthClause[] = present.map((group) => {
    const n = groups[group];
    const whole = present.length === 1 && n === total;
    const words = CLAUSE_TEXT[group];
    return {
      group,
      count: n,
      showCount: !whole,
      text: whole ? (total === 1 ? words.only : words.all) : n === 1 ? words.one : words.many,
      amount: group === "sweepable" ? amount : null,
    };
  });

  // "All of them are worth nothing" already says it, so the closing line is only added when
  // main holdings are in the mix.
  const tail =
    groups.sweepable === 0 && groups.core > 0 ? "Nothing is worth sweeping right now." : null;

  const spoken = clauses.map(
    (c) => `${c.showCount ? `${c.count.toLocaleString("en-US")} ` : ""}${c.text}${c.amount ? ` (${c.amount})` : ""}`
  );
  const joined =
    spoken.length <= 1
      ? spoken.join("")
      : `${spoken.slice(0, -1).join(", ")} and ${spoken[spoken.length - 1]}`;
  const sentence = [
    `${total.toLocaleString("en-US")} ${lead}`,
    joined ? `${joined}.` : "",
    tail ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return { total, lead, clauses, tail, sentence };
}
