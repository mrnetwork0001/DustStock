/**
 * Solana Actions / Blinks endpoint: "Sweep your forgotten coins into a tokenized stock".
 *
 *   GET     -> ActionGetResponse (card + one button). Makes no CoinGecko call.
 *   POST    -> three cases, all on this one URL:
 *     1. no `s` param      : scan the wallet, pick the most valuable sweepable coin that
 *                            passes every check, return
 *                            { type: "transaction", transaction, message, links.next }
 *     2. `s` (a next coin) : build the swap for exactly the coin the previous card named
 *                            (the head of the signed queue), or refuse. Never a substitute.
 *     3. `s` (a callback)  : the Blink client POSTs { account, signature } here after the
 *                            swap; we verify that swap on Solana, then answer with the next
 *                            Action card, or a "completed" Action that says what was swept
 *   OPTIONS -> CORS preflight
 *
 * Action chaining follows the Solana Actions spec (v2.4): the transaction response carries
 * `links.next = { type: "post", href }` (PostNextActionLink, same-origin callback), the
 * callback receives a NextActionPostRequest and returns a NextAction.
 *
 * A Blink signs one transaction at a time, so each coin is its own swap and its own approval.
 *
 * Safety (same rules as the in-app sweeper, see /api/swap and DustSweeper.tsx):
 *   - only coins the shared classifier calls "sweepable" (never "core" or "dead")
 *   - price-impact hard cap, dynamic slippage with a ceiling, capped priority fee
 *   - refuse a coin when the quote keeps less than 90% of its CoinGecko value
 *   - no fallback prices: without a live price for the coin AND for the stock, nothing is built
 *
 * Honesty: a coin is only called "swapped" when the transaction itself, read from Solana,
 * shows this wallet signed it, it succeeded, the coin went down and the stock went up
 * (src/lib/swap-verify.ts). Everything else is "could not confirm".
 *
 * Quota: the chain state travels in the URL, signed, so later steps reprice only the handful
 * of coins found by the first scan (cached) instead of rescanning the whole wallet.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { hasCoinGeckoKey } from "@/lib/coingecko";
import { enrichTokenNames, priceAndClassifyHoldings, shortMint } from "@/lib/dust-scan";
import { clientIp, publicOrigin, rateLimit } from "@/lib/http";
import {
  JupiterNoRouteError,
  MAX_PRICE_IMPACT_FRACTION,
  SWEEP_MAX_SLIPPAGE_BPS,
  buildJupiterSwapTransaction,
  getJupiterQuote,
  getPriceImpactFraction,
} from "@/lib/jupiter";
import {
  DEFAULT_MAX_DUST_USD,
  MIN_DUST_VALUE_USD,
  classifyTokenStatus,
  fetchUiAmountMultipliers,
  fetchWalletSplHoldings,
  getSolanaConnection,
  parseSolanaAddress,
} from "@/lib/solana";
import { verifySwap } from "@/lib/swap-verify";
import { findTokenizedAsset, TOKENIZED_ASSETS } from "@/lib/tokens";
import type { ScannedDustToken, TokenizedAsset } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** A scan, up to 6 quotes and a transaction build can take a while on a slow RPC. */
export const maxDuration = 60;

/* ------------------------------------------------------------------ */
/* Limits                                                              */
/* ------------------------------------------------------------------ */

/**
 * Most coins one Blink scan will price. CoinGecko's Demo tier prices 30 addresses per call
 * and the stock's own mint rides in the same batch, so 59 coins + 1 stock = 60 addresses =
 * at most 2 price calls per fresh scan (the in-app scan allows 300 = 10 calls).
 */
const MAX_PRICED_MINTS = 59;
/** Most coins one Blink visit will sweep (one wallet approval each). Also bounds the URL state. */
const MAX_CHAIN_COINS = 6;
/** Refuse a coin when the quote is worth less than this share of its CoinGecko value. */
const MIN_VALUE_KEPT = 0.9;
/** A whole chain (first scan to last step) must finish within this long; links die after it. */
const CHAIN_MAX_AGE_MS = 30 * 60_000;

/**
 * Rate limits.
 *
 * Per visitor: a fresh scan is the expensive request, so it gets far less than the stock
 * Blink's 30/min (a real person scans once, maybe retries). Chained steps need two POSTs
 * per coin (the swap and its callback), so 12 a minute covers a full 6-coin visit.
 *
 * Across everyone: one shared budget counted in worst-case CoinGecko calls.
 *   fresh scan = 3 (2 price calls for 60 addresses + 1 name lookup for the queue)
 *   step       = 1 (reprices at most 6 coins + the stock, and only if the cache expired)
 * 24 a minute for this Blink + at most 3 a minute for the market page = 27, under the
 * Demo tier's 30 calls a minute.
 */
const SCAN_PER_MINUTE = 3;
const SCAN_PER_HOUR = 12;
const STEP_PER_MINUTE = 12;
const COINGECKO_BUDGET_PER_MINUTE = 24;
const SCAN_COST = 3;
const STEP_COST = 1;
const COINGECKO_BUDGET_KEY = "sweep-coingecko-budget:everyone";

/* ------------------------------------------------------------------ */
/* Response helpers (same headers as the stock Action)                 */
/* ------------------------------------------------------------------ */

const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "Content-Type": "application/json",
  "X-Action-Version": "2.4.2",
  // Solana mainnet-beta (CAIP-2)
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

type RouteContext = { params: Promise<{ symbol: string }> };

function json(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Cache-Control": "no-store", ...ACTION_HEADERS, ...extraHeaders },
  });
}

/** Spec-shaped error: `ActionError` is `{ message }` with an HTTP error status. */
function actionError(message: string, status: number, extraHeaders?: Record<string, string>) {
  return json({ message }, status, extraHeaders);
}

function tooFast(retryAfterSeconds: number) {
  return actionError("You're going a little fast. Please wait a moment and try again.", 429, {
    "Retry-After": String(retryAfterSeconds),
  });
}

function tooBusy(retryAfterSeconds: number) {
  return actionError(
    "Lots of people are sweeping right now. Nothing was sent. Please try again in a minute.",
    429,
    { "Retry-After": String(retryAfterSeconds) }
  );
}

/**
 * The asset this Blink buys, or a 404. Only the stock / fund / gold tokens are targets:
 * digital dollars are not something you "sweep into" here. The raw path segment is never
 * repeated on a card unless it is a short, plain ticker.
 */
function resolveAsset(symbol: string): TokenizedAsset | Response {
  const asset = findTokenizedAsset(symbol);
  if (asset && asset.category !== "Stablecoin") return asset;
  return actionError(
    /^[A-Za-z0-9]{1,10}$/.test(symbol)
      ? `We don't have a sweep for "${symbol}" on DustStock.`
      : "We don't have that asset on DustStock.",
    404
  );
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

function formatUsd(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatAmount(value: number): string {
  return value.toLocaleString("en-US", {
    maximumFractionDigits: value >= 100 ? 0 : value >= 1 ? 2 : 6,
  });
}

const TICKER_PATTERN = /^[A-Za-z0-9$_]{2,12}$/;

/**
 * Tickers of assets this Blink never sweeps. Those mints are "core" in the classifier, so a
 * coin in the queue that carries one of these tickers is by definition a different coin
 * using a familiar name. It is shown by its address instead.
 */
const RESERVED_TICKERS = new Set(
  [
    ...TOKENIZED_ASSETS.flatMap((a) => [a.symbol, a.underlying]),
    "SOL",
    "WSOL",
    "USDC",
    "USDT",
    "PYUSD",
    "USDS",
    "JitoSOL",
    "mSOL",
    "bSOL",
    "JupSOL",
    "INF",
  ].map((t) => t.toLowerCase())
);

/**
 * Coin tickers come from whoever created the coin, so they are untrusted text that ends up
 * on a shared card. Returns a short, plain ticker, or null (then the address is shown).
 */
function safeTicker(symbol: string | undefined): string | null {
  const cleaned = (symbol ?? "").replace(/[^A-Za-z0-9$_]/g, "").slice(0, 12);
  if (!TICKER_PATTERN.test(cleaned)) return null;
  if (RESERVED_TICKERS.has(cleaned.replace(/[$_]/g, "").toLowerCase())) return null;
  return cleaned;
}

function listOf(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function coins(count: number): string {
  return count === 1 ? "1 coin" : `${count} coins`;
}

/* ------------------------------------------------------------------ */
/* Signed chain state (travels in the `s` query parameter)             */
/* ------------------------------------------------------------------ */

interface ChainState {
  /** Wallet this chain belongs to */
  a: string;
  /** When the chain STARTED (ms). Never refreshed, so every link dies CHAIN_MAX_AGE_MS later. */
  t: number;
  /** Coins still to offer. The head is the coin the current card names. */
  q: string[];
  /** Swaps verified on Solana */
  ok: string[];
  /** Not swapped: no fair price, no route, or no longer sweepable. No transaction was built. */
  bad: string[];
  /** Handed to the wallet, but the swap could not be verified */
  un: string[];
  /** Callback links only: the coin whose swap was just handed to the wallet */
  cur?: string;
  /** Sweepable coins found by the scan beyond MAX_CHAIN_COINS */
  more: number;
  /** Cleaned display ticker per coin, where there is one */
  n: Record<string, string>;
}

const secretStore = globalThis as unknown as { __dustStockBlinkSecret?: Buffer };

/**
 * Key for signing the chain state. ACTIONS_STATE_SECRET if set; otherwise derived (one-way)
 * from the server-only CoinGecko key so every server instance agrees without extra setup;
 * otherwise (no real key, same test as coingecko.ts, so nothing can be priced anyway)
 * random per process.
 */
function stateKey(): Buffer {
  const explicit = (process.env.ACTIONS_STATE_SECRET ?? "").trim();
  if (explicit) return createHash("sha256").update(explicit).digest();
  if (hasCoinGeckoKey()) {
    return createHmac("sha256", (process.env.COINGECKO_API_KEY ?? "").trim())
      .update("duststock-sweep-blink-state-v2")
      .digest();
  }
  return (secretStore.__dustStockBlinkSecret ??= randomBytes(32));
}

function sign(payload: string, symbol: string): string {
  return createHmac("sha256", stateKey()).update(`v2.${symbol}.${payload}`).digest("base64url");
}

function encodeState(state: ChainState, symbol: string): string {
  const payload = Buffer.from(JSON.stringify(state), "utf8").toString("base64url");
  return `${payload}.${sign(payload, symbol)}`;
}

function isMint(value: unknown): value is string {
  return typeof value === "string" && parseSolanaAddress(value) !== null;
}

function isMintList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= MAX_CHAIN_COINS && value.every(isMint);
}

function isTickerMap(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= MAX_CHAIN_COINS &&
    entries.every(([mint, ticker]) => isMint(mint) && typeof ticker === "string" && TICKER_PATTERN.test(ticker))
  );
}

/** Returns the state only if we signed it for this asset, it is well formed and not expired. */
function decodeState(raw: string, symbol: string): ChainState | "expired" | null {
  if (raw.length > 4000) return null;
  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = raw.slice(0, dot);
  const given = Buffer.from(raw.slice(dot + 1));
  const expected = Buffer.from(sign(payload, symbol));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as ChainState;
    if (typeof s !== "object" || s === null) return null;
    if (!isMint(s.a) || typeof s.t !== "number" || !Number.isFinite(s.t)) return null;
    if (!isMintList(s.q) || !isMintList(s.ok) || !isMintList(s.bad) || !isMintList(s.un)) return null;
    if (s.cur !== undefined && !isMint(s.cur)) return null;
    if (!isTickerMap(s.n)) return null;
    const age = Date.now() - s.t;
    if (age > CHAIN_MAX_AGE_MS || age < -60_000) return "expired";
    return { ...s, more: Number.isInteger(s.more) && s.more > 0 ? Math.min(s.more, 1000) : 0 };
  } catch {
    return null;
  }
}

function label(state: ChainState, mint: string): string {
  return state.n[mint] ?? `coin ${shortMint(mint)}`;
}

function labels(state: ChainState, mints: string[]): string {
  return listOf(mints.map((m) => label(state, m)));
}

/** Relative URL of this Action. The state keeps its original start time (no refresh). */
function actionPath(asset: TokenizedAsset, state?: ChainState): string {
  const base = `/api/actions/sweep/${encodeURIComponent(asset.symbol)}`;
  return state ? `${base}?s=${encodeState(state, asset.symbol)}` : base;
}

/* ------------------------------------------------------------------ */
/* Scan + pricing                                                      */
/* ------------------------------------------------------------------ */

class WalletReadError extends Error {}

interface Scan {
  /** Sweepable coins only, most valuable first */
  sweepable: ScannedDustToken[];
  /** Live CoinGecko price of the stock being bought, per displayed unit. null = unavailable */
  targetPriceUsd: number | null;
  pricingAvailable: boolean;
  pricingMessage?: string;
  /** Coins in the wallet that are candidates at all (not SOL, digital dollars, stocks, staked SOL) */
  candidateCount: number;
  /** Candidates beyond MAX_PRICED_MINTS that were not priced */
  notCheckedCount: number;
}

/**
 * Reads the wallet and classifies its coins with the same code path as /api/dust.
 * `onlyMints` restricts pricing to coins an earlier scan already found (chained steps).
 * The stock's own price rides along in the same cached CoinGecko batch.
 */
async function scanWallet(account: string, asset: TokenizedAsset, onlyMints?: string[]): Promise<Scan> {
  let holdings;
  try {
    holdings = await fetchWalletSplHoldings(account);
  } catch (error) {
    throw new WalletReadError(error instanceof Error ? error.message : String(error));
  }

  // Coins the classifier always leaves alone because of what they are need no price,
  // so they don't use up the pricing cap.
  let candidates = holdings.filter(
    (h) => classifyTokenStatus({ mint: h.mint, priceUsd: null, valueUsd: 0 }).status !== "core"
  );
  if (onlyMints) {
    const wanted = new Set(onlyMints);
    candidates = candidates.filter((h) => wanted.has(h.mint));
  }

  const { tokens, pricing, notCheckedCount } = await priceAndClassifyHoldings(candidates, {
    maxDustUsd: DEFAULT_MAX_DUST_USD,
    maxPricedTokens: MAX_PRICED_MINTS,
    alsoPrice: [asset.mint],
  });

  const target = pricing.prices[asset.mint];
  return {
    sweepable: tokens.filter((t) => t.status === "sweepable"),
    targetPriceUsd: target && Number.isFinite(target.priceUsd) && target.priceUsd > 0 ? target.priceUsd : null,
    pricingAvailable: pricing.pricingAvailable,
    pricingMessage: pricing.pricingMessage,
    candidateCount: candidates.length,
    notCheckedCount,
  };
}

/**
 * xStocks use a Token-2022 "scaled UI amount": one displayed unit = raw / 10^decimals * multiplier,
 * and CoinGecko's price is per displayed unit. Read on-chain, cached for an hour, never guessed.
 */
async function readMultiplier(asset: TokenizedAsset): Promise<number | null> {
  try {
    // Same mint list as the market page, so both share one cached RPC read.
    const all = await fetchUiAmountMultipliers(TOKENIZED_ASSETS.map((a) => a.mint));
    const value = all[asset.mint] ?? null;
    return value !== null && value > 0 ? value : null;
  } catch {
    return null;
  }
}

interface SwapTerms {
  account: string;
  targetPriceUsd: number;
  multiplier: number;
}

/**
 * Quotes ONE coin into the asset and applies every safety rule.
 * Returns null when this coin must not be swapped right now (no route, price impact above
 * the cap, or the quote keeps under 90% of its CoinGecko value). With `build` it also
 * returns the unsigned transaction. Upstream failures throw.
 */
async function quoteCoin(
  token: ScannedDustToken,
  asset: TokenizedAsset,
  terms: SwapTerms,
  build: boolean
): Promise<{ received: number; swapTransaction?: string } | null> {
  let quote;
  try {
    quote = await getJupiterQuote({
      inputMint: token.mint,
      outputMint: asset.mint,
      amount: token.rawAmount, // the whole balance of this coin
      slippageBps: SWEEP_MAX_SLIPPAGE_BPS,
    });
  } catch (error) {
    if (error instanceof JupiterNoRouteError) return null;
    throw error;
  }

  // Same hard cap as /api/swap: nothing is built above it.
  const impact = getPriceImpactFraction(quote);
  if (impact !== null && impact > MAX_PRICE_IMPACT_FRACTION) return null;

  // Same rule as the in-app sweeper: the quote must keep at least 90% of the coin's
  // CoinGecko value, measured at CoinGecko's live price for the stock.
  const received = (Number(quote.outAmount) / 10 ** asset.decimals) * terms.multiplier;
  const receivedUsd = received * terms.targetPriceUsd;
  if (!Number.isFinite(receivedUsd) || !(receivedUsd >= token.valueUsd * MIN_VALUE_KEPT)) return null;

  if (!build) return { received };
  const { swapTransaction } = await buildJupiterSwapTransaction({
    quoteResponse: quote,
    userPublicKey: terms.account,
    // Jupiter picks the smallest price tolerance that works, never above the cap.
    dynamicSlippageMaxBps: SWEEP_MAX_SLIPPAGE_BPS,
  });
  return { received, swapTransaction };
}

/* ------------------------------------------------------------------ */
/* Handlers                                                            */
/* ------------------------------------------------------------------ */

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { symbol } = await context.params;
  const asset = resolveAsset(symbol);
  if (asset instanceof Response) return asset;

  // The card can't know the wallet yet, so it shows no amounts and makes no price request.
  const low = formatUsd(MIN_DUST_VALUE_USD);
  const high = formatUsd(DEFAULT_MAX_DUST_USD);
  return json({
    type: "action",
    icon: `${publicOrigin(request)}/icon-512.png`,
    title: `Sweep your forgotten coins into ${asset.name} (${asset.symbol})`,
    description: [
      `Swaps small leftover coins in your wallet into ${asset.name}, one coin at a time. You approve each swap in your wallet, up to ${MAX_CHAIN_COINS} coins per visit.`,
      `It checks up to ${MAX_PRICED_MINTS} coins and can swap any of them that is worth between ${low} and ${high} and is actively traded, the most valuable of those first.`,
      `Always left alone: SOL, digital dollars (USDC, USDT, PYUSD, USDS), tokenized stocks, staked SOL (JitoSOL, mSOL, bSOL, JupSOL, INF) and any coin worth more than ${high}.`,
      `Any other coin in that range can be swapped, so read each request in your wallet before you approve it.`,
      "Prices from CoinGecko.",
    ].join(" "),
    label: "Sweep my coins",
    links: {
      actions: [{ type: "transaction", label: "Sweep my coins", href: actionPath(asset) }],
    },
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { symbol } = await context.params;
  const asset = resolveAsset(symbol);
  if (asset instanceof Response) return asset;

  const ip = clientIp(request);
  const rawState = new URL(request.url).searchParams.get("s");

  // Chained steps: check our own signature first (cheap, no upstream call), so junk links
  // are turned away without creating a rate-limit bucket or touching anything else.
  let state: ChainState | null = null;
  if (rawState !== null) {
    const decoded = decodeState(rawState, asset.symbol);
    if (decoded === "expired") {
      return actionError(
        "This sweep has expired. Nothing was sent. Open the link again to start a fresh one.",
        400
      );
    }
    if (!decoded) {
      return actionError("This link isn't valid. Nothing was sent. Open the original link again.", 400);
    }
    state = decoded;
    const limit = rateLimit(`sweep-step:${ip}`, STEP_PER_MINUTE, 60_000);
    if (!limit.allowed) return tooFast(limit.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return actionError("We couldn't read your wallet details. Please try again.", 400);
  }
  const accountKey = parseSolanaAddress((body as { account?: unknown } | null)?.account);
  if (!accountKey) {
    return actionError("That doesn't look like a valid Solana wallet address.", 400);
  }
  const account = accountKey.toBase58();

  if (!state) {
    // Fresh scan: the expensive request, so the strict limits apply (after cheap validation,
    // so a malformed request doesn't use up a real visitor's allowance).
    const perMinute = rateLimit(`sweep-scan:${ip}`, SCAN_PER_MINUTE, 60_000);
    if (!perMinute.allowed) return tooFast(perMinute.retryAfterSeconds);
    const perHour = rateLimit(`sweep-scan-hour:${ip}`, SCAN_PER_HOUR, 60 * 60_000);
    if (!perHour.allowed) return tooFast(perHour.retryAfterSeconds);
    const budget = rateLimit(COINGECKO_BUDGET_KEY, COINGECKO_BUDGET_PER_MINUTE, 60_000, SCAN_COST);
    if (!budget.allowed) return tooBusy(budget.retryAfterSeconds);
    return startSweep(asset, account);
  }

  if (state.a !== account) {
    return actionError(
      "This sweep was started with a different wallet. Nothing was sent. Open the link again to start with this wallet.",
      400
    );
  }

  if (state.cur !== undefined) {
    return afterSwap(request, asset, state, (body as { signature?: unknown } | null)?.signature);
  }

  const budget = rateLimit(COINGECKO_BUDGET_KEY, COINGECKO_BUDGET_PER_MINUTE, 60_000, STEP_COST);
  if (!budget.allowed) return tooBusy(budget.retryAfterSeconds);
  return sweepNamedCoin(asset, state);
}

/* ------------------------------------------------------------------ */
/* Shared refusals                                                     */
/* ------------------------------------------------------------------ */

function scanFailure(error: unknown, suffix: string) {
  if (error instanceof WalletReadError) {
    return actionError(
      `We couldn't read this wallet right now. Nothing was sent. Please try again in a moment.${suffix}`,
      502
    );
  }
  console.error("[actions/sweep] scan failed", error);
  return actionError(
    `We couldn't check this wallet's coins right now. Nothing was sent. Please try again in a moment.${suffix}`,
    502
  );
}

/** Live stock price and on-chain multiplier, or the refusal to send. Nothing is ever guessed. */
async function swapTerms(
  asset: TokenizedAsset,
  account: string,
  scan: Scan,
  suffix: string
): Promise<SwapTerms | Response> {
  // Without a live price for the stock we can't tell whether a quote is fair: refuse.
  if (scan.targetPriceUsd === null) {
    return actionError(
      `We can't get a live price for ${asset.symbol} right now, so we can't check that you'd get a fair deal. Nothing was sent. Please try again in a minute.${suffix}`,
      503
    );
  }
  const multiplier = await readMultiplier(asset);
  if (multiplier === null) {
    return actionError(
      `We couldn't read ${asset.symbol}'s details from Solana right now, so we can't check that you'd get a fair deal. Nothing was sent. Please try again in a minute.${suffix}`,
      503
    );
  }
  return { account, targetPriceUsd: scan.targetPriceUsd, multiplier };
}

function swapMessage(
  asset: TokenizedAsset,
  token: ScannedDustToken,
  name: string,
  received: number,
  remaining: number,
  extra = ""
): string {
  return [
    `Swapping ${formatAmount(token.balance)} ${name} (worth about ${formatUsd(token.valueUsd)}) into about ${received.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${asset.symbol}.`,
    remaining > 0 ? `${coins(remaining)} more to go after this one.` : "",
    extra,
    "Prices from CoinGecko.",
  ]
    .filter(Boolean)
    .join(" ");
}

/* ------------------------------------------------------------------ */
/* First request: scan, then swap the most valuable coin that passes   */
/* ------------------------------------------------------------------ */

async function startSweep(asset: TokenizedAsset, account: string) {
  let scan: Scan;
  try {
    scan = await scanWallet(account, asset);
  } catch (error) {
    return scanFailure(error, "");
  }

  const notChecked =
    scan.notCheckedCount > 0
      ? ` This wallet holds more coins than we can check in one go, so ${coins(scan.notCheckedCount)} were not looked at.`
      : "";

  if (scan.sweepable.length === 0) {
    if (!scan.pricingAvailable) {
      return actionError(
        `${scan.pricingMessage ?? "Live prices are temporarily unavailable. Please try again in a moment."} We won't guess what your coins are worth, so nothing was sent.`,
        503
      );
    }
    if (scan.candidateCount === 0) {
      return actionError(
        "We didn't find any small leftover coins in this wallet, so there is nothing to sweep. Nothing was sent.",
        422
      );
    }
    return actionError(
      `We checked ${coins(Math.min(scan.candidateCount, MAX_PRICED_MINTS))} in this wallet and none can be swept: each one is worth under ${formatUsd(MIN_DUST_VALUE_USD)}, has nobody trading it, or is worth more than ${formatUsd(DEFAULT_MAX_DUST_USD)} and is left alone. Nothing was sent.${notChecked}`,
      422
    );
  }

  const terms = await swapTerms(asset, account, scan, "");
  if (terms instanceof Response) return terms;

  // The queue (and the tickers shown for it) is fixed once, here.
  const queue = scan.sweepable.slice(0, MAX_CHAIN_COINS);
  await enrichTokenNames(queue, MAX_CHAIN_COINS);
  const tickers: Record<string, string> = {};
  for (const token of queue) {
    const ticker = safeTicker(token.symbol);
    if (ticker) tickers[token.mint] = ticker;
  }
  const state: ChainState = {
    a: account,
    t: Date.now(),
    q: [],
    ok: [],
    bad: [],
    un: [],
    more: scan.sweepable.length - queue.length,
    n: tickers,
  };

  // Nothing has been shown to the visitor yet, so here (and only here) we may move down the
  // list: the first coin that passes every check is the one named in the wallet request.
  const skipped: string[] = [];
  try {
    for (const token of queue) {
      const result = await quoteCoin(token, asset, terms, true);
      if (!result?.swapTransaction) {
        skipped.push(token.mint);
        continue;
      }
      const remaining = queue.filter((t) => t.mint !== token.mint && !skipped.includes(t.mint));
      const next: ChainState = {
        ...state,
        cur: token.mint,
        q: remaining.map((t) => t.mint),
        bad: skipped,
      };
      const qualifier =
        scan.notCheckedCount > 0
          ? `This is the most valuable of the ${MAX_PRICED_MINTS} coins we checked.${notChecked}`
          : "";
      return json({
        type: "transaction",
        transaction: result.swapTransaction,
        message: swapMessage(asset, token, label(state, token.mint), result.received, remaining.length, qualifier),
        links: { next: { type: "post", href: actionPath(asset, next) } },
      });
    }
  } catch (error) {
    console.error("[actions/sweep] failed to build swap", error);
    return actionError(
      "We couldn't prepare this swap right now. Nothing was sent. Please try again in a minute.",
      502
    );
  }

  return actionError(
    `We tried ${skipped.length === 1 ? `your ${label(state, skipped[0])}` : `your ${skipped.length} most valuable small coins`} and couldn't get a fair price right now, so nothing was sent. Please try again later, or open DustStock to pick coins yourself.${notChecked}`,
    422
  );
}

/* ------------------------------------------------------------------ */
/* Chained step: swap exactly the coin the card named, or refuse       */
/* ------------------------------------------------------------------ */

async function sweepNamedCoin(asset: TokenizedAsset, state: ChainState) {
  const already = state.ok.length > 0 ? ` Already swapped: ${labels(state, state.ok)}.` : "";
  const named = state.q[0];
  if (!named) {
    return actionError(`There are no more coins to sweep. Nothing was sent.${already}`, 422);
  }
  const name = label(state, named);
  // The button said "Sweep <this coin>". If that coin can't be swapped now, the answer is a
  // refusal. Putting a different coin into the wallet request would not be what was agreed.
  const refuse = (why: string) =>
    actionError(
      `${why} Nothing was sent, and no other coin was swapped in its place. Open the link again to carry on with your other coins.${already}`,
      422
    );

  let scan: Scan;
  try {
    scan = await scanWallet(state.a, asset, [named]);
  } catch (error) {
    return scanFailure(error, already);
  }
  const token = scan.sweepable.find((t) => t.mint === named);
  if (!token) {
    if (!scan.pricingAvailable) {
      return actionError(
        `${scan.pricingMessage ?? "Live prices are temporarily unavailable. Please try again in a moment."} We won't guess what your ${name} is worth, so nothing was sent.${already}`,
        503
      );
    }
    return refuse(`Your ${name} can't be swept any more: it is no longer in this wallet, or its value has moved outside the range we sweep.`);
  }

  const terms = await swapTerms(asset, state.a, scan, already);
  if (terms instanceof Response) return terms;

  try {
    const result = await quoteCoin(token, asset, terms, true);
    if (!result?.swapTransaction) {
      return refuse(`We couldn't get a fair price for your ${name} just now.`);
    }
    const next: ChainState = { ...state, cur: named, q: state.q.slice(1) };
    return json({
      type: "transaction",
      transaction: result.swapTransaction,
      message: swapMessage(asset, token, name, result.received, next.q.length),
      links: { next: { type: "post", href: actionPath(asset, next) } },
    });
  } catch (error) {
    console.error("[actions/sweep] failed to build swap", error);
    return actionError(
      `We couldn't prepare this swap right now. Nothing was sent. Please try again in a minute.${already}`,
      502
    );
  }
}

/* ------------------------------------------------------------------ */
/* Callback: verify the swap on Solana, then offer the next coin       */
/* ------------------------------------------------------------------ */

async function afterSwap(
  request: NextRequest,
  asset: TokenizedAsset,
  callback: ChainState,
  signature: unknown
) {
  const cur = callback.cur as string;
  // The signature comes from the caller, so it proves nothing by itself. Read the transaction
  // and require: succeeded, signed by this wallet, this coin went down, the stock went up.
  const verified = await verifySwap(getSolanaConnection(), {
    signature,
    account: callback.a,
    soldMint: cur,
    boughtMint: asset.mint,
  });

  const state: ChainState = { ...callback, cur: undefined };
  if (!state.ok.includes(cur) && !state.bad.includes(cur) && !state.un.includes(cur)) {
    if (verified) state.ok = [...state.ok, cur];
    else state.un = [...state.un, cur];
  }
  const curName = label(state, cur);
  const icon = `${publicOrigin(request)}/icon-512.png`;

  // Find the next coin to NAME on the card. It is quoted now, with every safety rule, so the
  // card only names a coin that can actually be swapped. Coins that fail are recorded as not
  // swapped (no transaction is ever built for them).
  let nextToken: ScannedDustToken | null = null;
  let nextQueue: string[] = [];
  const newlySkipped: string[] = [];
  let checkFailed = false;
  if (state.q.length > 0) {
    const budget = rateLimit(COINGECKO_BUDGET_KEY, COINGECKO_BUDGET_PER_MINUTE, 60_000, STEP_COST);
    if (!budget.allowed) {
      checkFailed = true;
    } else {
      try {
        const scan = await scanWallet(state.a, asset, state.q);
        const multiplier = scan.targetPriceUsd !== null ? await readMultiplier(asset) : null;
        if (!scan.pricingAvailable || scan.targetPriceUsd === null || multiplier === null) {
          checkFailed = true;
        } else {
          const terms: SwapTerms = { account: state.a, targetPriceUsd: scan.targetPriceUsd, multiplier };
          const sweepable = new Map(scan.sweepable.map((t) => [t.mint, t]));
          for (let i = 0; i < state.q.length; i++) {
            const mint = state.q[i];
            const token = sweepable.get(mint);
            if (token && (await quoteCoin(token, asset, terms, false))) {
              nextToken = token;
              nextQueue = state.q.slice(i);
              break;
            }
            newlySkipped.push(mint);
          }
        }
      } catch {
        checkFailed = true;
      }
    }
  }
  if (!checkFailed) state.bad = [...state.bad, ...newlySkipped.filter((m) => !state.bad.includes(m))];

  const lastStep = verified
    ? `Your ${curName} was swapped into ${asset.symbol}. We checked that swap on Solana.`
    : `We could not confirm the ${curName} swap. Check your wallet to see if it went through.`;

  if (nextToken) {
    const name = label(state, nextToken.mint);
    return json({
      type: "action",
      icon,
      title: `Next: sweep your ${name} into ${asset.symbol}`,
      description: [
        lastStep,
        newlySkipped.length > 0
          ? `Skipped ${labels(state, newlySkipped)}: ${newlySkipped.length === 1 ? "it" : "they"} can't be swapped at a fair price right now, so we did not ask your wallet to swap ${newlySkipped.length === 1 ? "it" : "them"}.`
          : "",
        `Next up: ${formatAmount(nextToken.balance)} ${name}, worth about ${formatUsd(nextToken.valueUsd)}.`,
        nextQueue.length > 1
          ? `Up to ${coins(nextQueue.length - 1)} more after that.`
          : "This is the last one.",
        "You can stop here at any time. Prices from CoinGecko.",
      ]
        .filter(Boolean)
        .join(" "),
      label: `Sweep ${name}`,
      links: {
        actions: [
          {
            type: "transaction",
            label: `Sweep ${name}`,
            href: actionPath(asset, { ...state, q: nextQueue }),
          },
        ],
      },
    });
  }

  const parts: string[] = [];
  if (state.ok.length > 0) {
    parts.push(
      `Swapped into ${asset.name} (${asset.symbol}): ${labels(state, state.ok)}. We checked ${state.ok.length === 1 ? "that swap" : "those swaps"} on Solana, and your ${asset.symbol} is in your wallet.`
    );
  }
  if (state.un.length > 0) {
    parts.push(
      `We could not confirm: ${labels(state, state.un)}. Check your wallet to see if ${state.un.length === 1 ? "it" : "they"} went through.`
    );
  }
  if (state.bad.length > 0) {
    parts.push(
      `Not swapped: ${labels(state, state.bad)}. We did not ask your wallet to swap ${state.bad.length === 1 ? "it" : "them"}.`
    );
  }
  if (checkFailed) {
    parts.push(
      "We couldn't check your remaining coins right now. Open this link again in a few minutes to carry on."
    );
  } else if (state.more > 0) {
    parts.push(
      `The first check found ${coins(state.more)} more that could be swept. Open this link again to carry on.`
    );
  }

  return json({
    type: "completed",
    icon,
    title:
      state.ok.length > 0
        ? `Sweep finished: ${coins(state.ok.length)} swapped into ${asset.symbol}`
        : state.un.length > 0
          ? "Sweep not confirmed"
          : "Nothing was swept",
    description: parts.join(" "),
    label: "Done",
  });
}
