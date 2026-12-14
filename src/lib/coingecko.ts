/**
 * Server-side CoinGecko client. Never import this from a "use client" component:
 * it reads COINGECKO_API_KEY, which must stay on the server.
 *
 * Endpoints used (all documented at https://docs.coingecko.com):
 *  - GET /onchain/simple/networks/solana/token_price/{addresses}   live price, 24h change, liquidity, volume per mint
 *  - GET /onchain/networks/solana/tokens/multi/{addresses}         real symbol / name / logo per mint
 *  - GET /coins/markets?ids=...&sparkline=true                     7-day sparkline per tokenized stock + SOL price (one call)
 *  - GET /rwas/markets?ids=...                                     reference price of the real-world asset (one call)
 *
 * Rule: every number returned from here is live CoinGecko data or null. There are no
 * hardcoded or estimated prices anywhere.
 */
import { fetchUiAmountMultipliers } from "./solana";
import { RWA_REFERENCE_IDS, TOKENIZED_ASSETS } from "./tokens";
import type { PriceSource, StockMarketItem } from "./types";

export type { StockMarketItem, PriceSource };

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

const PLACEHOLDER_KEYS = new Set(["", "your_coingecko_api_key_here", "changeme"]);
const SOLANA_NETWORK = "solana";
const REQUEST_TIMEOUT_MS = 10_000;

/** True when a real (non-placeholder) CoinGecko key is configured. Never exposes the key. */
export function hasCoinGeckoKey(): boolean {
  return !PLACEHOLDER_KEYS.has((process.env.COINGECKO_API_KEY ?? "").trim().toLowerCase());
}

function getConfig() {
  const rawKey = (process.env.COINGECKO_API_KEY ?? "").trim();
  const hasKey = !PLACEHOLDER_KEYS.has(rawKey.toLowerCase());
  const tier = (process.env.COINGECKO_API_TIER ?? "demo").trim().toLowerCase();
  const isPro = hasKey && tier !== "demo" && tier !== "";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (hasKey) headers[isPro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = rawKey;
  return {
    hasKey,
    isPro,
    headers,
    baseUrl: isPro ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3",
    // Per-request address limits from the CoinGecko docs (Demo vs Analyst and above).
    priceChunkSize: isPro ? 100 : 30,
    infoChunkSize: isPro ? 50 : 30,
  };
}

function priceTtlMs(): number {
  const seconds = Number(process.env.COINGECKO_PRICE_TTL_SECONDS);
  return (Number.isFinite(seconds) && seconds >= 10 ? seconds : 60) * 1000;
}

/**
 * If a refresh fails (rate limit, network blip), display data up to this old may still be
 * served, always with its real fetch time. This is for DISPLAY only: a SOL price used to
 * size a purchase goes through fetchSolPrice(), which never accepts anything older than
 * SOL_PRICE_MAX_AGE_MS.
 */
const MAX_STALE_MS = 5 * 60_000;
/** A SOL price older than this is never returned, whatever the cache settings are. */
export const SOL_PRICE_MAX_AGE_MS = 90_000;
/** The coin-markets call (SOL price + sparklines) refreshes at least this often while there is traffic. */
const COIN_MARKETS_MAX_TTL_MS = 60_000;
const INFO_TTL_MS = 6 * 60 * 60_000;
const INFO_MISSING_TTL_MS = 60 * 60_000;

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export type CoinGeckoFailure = "no-key" | "unauthorized" | "rate-limited" | "network" | "upstream";

export class CoinGeckoError extends Error {
  constructor(
    public readonly kind: CoinGeckoFailure,
    detail?: string
  ) {
    super(detail ? `CoinGecko ${kind}: ${detail}` : `CoinGecko ${kind}`);
    this.name = "CoinGeckoError";
  }
}

/** Plain-English message for the UI. Never mentions keys, status codes or endpoints. */
export function pricingMessageFor(kind: CoinGeckoFailure | undefined): string {
  switch (kind) {
    case "no-key":
    case "unauthorized":
      return "Live prices aren't set up on this site yet. Please check back soon.";
    case "rate-limited":
      return "Live prices are temporarily unavailable because of heavy traffic. Please try again in a minute.";
    default:
      return "Live prices are temporarily unavailable. Please try again in a moment.";
  }
}

function failureKind(error: unknown): CoinGeckoFailure {
  return error instanceof CoinGeckoError ? error.kind : "network";
}

/* ------------------------------------------------------------------ */
/* Shared state (kept on globalThis so dev hot-reloads don't burn API quota) */
/* ------------------------------------------------------------------ */

interface Entry<T> {
  value: T;
  fetchedAt: number;
}

interface CgState {
  cache: Map<string, Entry<unknown>>;
  inflight: Map<string, Promise<unknown>>;
  prices: Map<string, Entry<TokenPriceInfo | null>>;
  info: Map<string, Entry<TokenInfo | null>>;
  rateLimitedUntil: number;
}

const globalStore = globalThis as unknown as { __dustStockCg?: CgState };
const state: CgState = (globalStore.__dustStockCg ??= {
  cache: new Map(),
  inflight: new Map(),
  prices: new Map(),
  info: new Map(),
  rateLimitedUntil: 0,
});

/** Runs `loader` once even if several requests ask for the same key at the same time. */
function dedupe<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const running = state.inflight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const promise = loader().finally(() => state.inflight.delete(key));
  state.inflight.set(key, promise);
  return promise;
}

/** TTL cache + in-flight de-duplication. On failure, serves the last good value if it is recent. */
async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<Entry<T>> {
  const hit = state.cache.get(key) as Entry<T> | undefined;
  if (hit && Date.now() - hit.fetchedAt < ttlMs) return hit;
  return dedupe(`cache:${key}`, async () => {
    try {
      const entry: Entry<T> = { value: await loader(), fetchedAt: Date.now() };
      state.cache.set(key, entry);
      return entry;
    } catch (error) {
      if (hit && Date.now() - hit.fetchedAt < MAX_STALE_MS) return hit;
      throw error;
    }
  });
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

async function cgFetch<T>(path: string, opts: { keyRequired: boolean }): Promise<T> {
  const config = getConfig();
  if (opts.keyRequired && !config.hasKey) throw new CoinGeckoError("no-key");
  if (Date.now() < state.rateLimitedUntil) throw new CoinGeckoError("rate-limited", "cooling down");

  let res: Response;
  try {
    res = await fetch(`${config.baseUrl}${path}`, {
      headers: config.headers,
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new CoinGeckoError("network", error instanceof Error ? error.message : String(error));
  }

  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("retry-after"));
    const waitSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 120) : 30;
    state.rateLimitedUntil = Date.now() + waitSeconds * 1000;
    throw new CoinGeckoError("rate-limited", `HTTP 429`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new CoinGeckoError("unauthorized", `HTTP ${res.status}`);
  }
  if (!res.ok) throw new CoinGeckoError("upstream", `HTTP ${res.status}`);

  try {
    return (await res.json()) as T;
  } catch {
    throw new CoinGeckoError("upstream", "invalid JSON");
  }
}

/** Parses CoinGecko's string-or-number values. Anything that isn't a finite number becomes null. */
function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Solana addresses are case-sensitive: exact match first, case-insensitive only as a fallback. */
function pick(map: unknown, mint: string): unknown {
  if (!isRecord(map)) return undefined;
  if (mint in map) return map[mint];
  const lower = mint.toLowerCase();
  let found: unknown;
  let matches = 0;
  for (const key of Object.keys(map)) {
    if (key.toLowerCase() === lower) {
      found = map[key];
      matches += 1;
    }
  }
  return matches === 1 ? found : undefined;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function uniqueMints(mints: string[]): string[] {
  return Array.from(new Set(mints.filter((m) => typeof m === "string" && m.length > 0)));
}

/* ------------------------------------------------------------------ */
/* Onchain prices (any Solana token)                                   */
/* ------------------------------------------------------------------ */

export interface TokenPriceInfo {
  priceUsd: number;
  /** 24h price change in percent, null if CoinGecko has none */
  change24h: number | null;
  /** Total USD liquidity of this token across its Solana pools, null if unknown */
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  source: "coingecko-onchain";
  /** When this price was fetched from CoinGecko (ms since epoch) */
  fetchedAt: number;
}

export interface OnchainPricesResult {
  /** Only mints CoinGecko has a live price for. A mint missing here (and not in failedMints) has no market. */
  prices: Record<string, TokenPriceInfo>;
  /** Mints we could not check at all (no key, rate limit, network...). Not the same as "has no price". */
  failedMints: string[];
  /** false when at least one mint could not be checked */
  pricingAvailable: boolean;
  pricingMessage?: string;
  failure?: CoinGeckoFailure;
}

interface OnchainSimplePriceResponse {
  data?: { attributes?: Record<string, unknown> };
}

async function loadPriceChunk(mints: string[]): Promise<void> {
  const path =
    `/onchain/simple/networks/${SOLANA_NETWORK}/token_price/${mints.join(",")}` +
    `?include_24hr_price_change=true&include_total_reserve_in_usd=true&include_24hr_vol=true`;
  const json = await cgFetch<OnchainSimplePriceResponse>(path, { keyRequired: true });
  const attrs = json?.data?.attributes ?? {};
  const fetchedAt = Date.now();
  for (const mint of mints) {
    const priceUsd = num(pick(attrs.token_prices, mint));
    // Mints CoinGecko doesn't know are simply left out of the response: remember that as "no price".
    const info: TokenPriceInfo | null =
      priceUsd !== null && priceUsd > 0
        ? {
            priceUsd,
            change24h: num(pick(attrs.h24_price_change_percentage, mint)),
            liquidityUsd: num(pick(attrs.total_reserve_in_usd, mint)),
            volume24hUsd: num(pick(attrs.h24_volume_usd, mint)),
            source: "coingecko-onchain",
            fetchedAt,
          }
        : null;
    state.prices.set(mint, { value: info, fetchedAt });
  }
}

/**
 * Batch-prices Solana mints with CoinGecko's onchain API.
 * Returns price, 24h change, liquidity and 24h volume per mint.
 */
export async function fetchSolanaOnchainPrices(mints: string[]): Promise<OnchainPricesResult> {
  const wanted = uniqueMints(mints);
  const ttl = priceTtlMs();
  const now = Date.now();
  const stale = wanted.filter((mint) => {
    const hit = state.prices.get(mint);
    return !hit || now - hit.fetchedAt >= ttl;
  });

  let failure: CoinGeckoFailure | undefined;
  if (stale.length > 0) {
    const { priceChunkSize } = getConfig();
    // Sequential on purpose: keeps bursts small on the 30 calls/min Demo tier and
    // lets us stop immediately once CoinGecko says no.
    for (const group of chunk(stale, priceChunkSize)) {
      try {
        await dedupe(`price:${group.join(",")}`, () => loadPriceChunk(group));
      } catch (error) {
        failure = failureKind(error);
        break;
      }
    }
  }

  const prices: Record<string, TokenPriceInfo> = {};
  const failedMints: string[] = [];
  const after = Date.now();
  for (const mint of wanted) {
    const hit = state.prices.get(mint);
    const fresh = hit && after - hit.fetchedAt < ttl;
    const usableStale = hit && failure && after - hit.fetchedAt < MAX_STALE_MS;
    if (hit && (fresh || usableStale)) {
      if (hit.value) prices[mint] = hit.value;
    } else {
      failedMints.push(mint);
    }
  }

  const pricingAvailable = failedMints.length === 0;
  return {
    prices,
    failedMints,
    pricingAvailable,
    pricingMessage: pricingAvailable ? undefined : pricingMessageFor(failure),
    failure: pricingAvailable ? undefined : failure,
  };
}

/* ------------------------------------------------------------------ */
/* Token info: real symbol / name / logo                               */
/* ------------------------------------------------------------------ */

export interface TokenInfo {
  symbol: string;
  name: string;
  imageUrl: string | null;
}

interface TokensMultiResponse {
  data?: Array<{ attributes?: Record<string, unknown> }>;
}

function cleanImageUrl(value: unknown): string | null {
  // CoinGecko returns "missing.png" (a relative path) when it has no logo.
  return typeof value === "string" && /^https:\/\//i.test(value) ? value : null;
}

async function loadInfoChunk(mints: string[]): Promise<void> {
  const json = await cgFetch<TokensMultiResponse>(
    `/onchain/networks/${SOLANA_NETWORK}/tokens/multi/${mints.join(",")}`,
    { keyRequired: true }
  );
  const rows = Array.isArray(json?.data) ? json.data : [];
  const byAddress: Record<string, Record<string, unknown>> = {};
  for (const row of rows) {
    const attrs = row?.attributes;
    if (isRecord(attrs) && typeof attrs.address === "string") byAddress[attrs.address] = attrs;
  }
  const fetchedAt = Date.now();
  for (const mint of mints) {
    const attrs = pick(byAddress, mint);
    let info: TokenInfo | null = null;
    if (isRecord(attrs)) {
      const symbol = typeof attrs.symbol === "string" ? attrs.symbol.trim() : "";
      const name = typeof attrs.name === "string" ? attrs.name.trim() : "";
      if (symbol || name) {
        info = { symbol: symbol || name, name: name || symbol, imageUrl: cleanImageUrl(attrs.image_url) };
      }
    }
    state.info.set(mint, { value: info, fetchedAt });
  }
}

/**
 * Real symbol, name and logo per mint (CoinGecko onchain "tokens multi", chunked).
 * Names barely change, so results are cached for hours. Never throws: mints that
 * can't be resolved are just missing from the result.
 */
export async function fetchSolanaTokenInfo(mints: string[]): Promise<Record<string, TokenInfo>> {
  const wanted = uniqueMints(mints);
  const now = Date.now();
  const missing = wanted.filter((mint) => {
    const hit = state.info.get(mint);
    if (!hit) return true;
    return now - hit.fetchedAt >= (hit.value ? INFO_TTL_MS : INFO_MISSING_TTL_MS);
  });

  if (missing.length > 0) {
    const { infoChunkSize } = getConfig();
    for (const group of chunk(missing, infoChunkSize)) {
      try {
        await dedupe(`info:${group.join(",")}`, () => loadInfoChunk(group));
      } catch {
        break; // names are a nice-to-have; callers fall back to a shortened mint
      }
    }
  }

  const result: Record<string, TokenInfo> = {};
  for (const mint of wanted) {
    const hit = state.info.get(mint);
    if (hit?.value) result[mint] = hit.value;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Coin market data: sparklines + SOL price (one call)                 */
/* ------------------------------------------------------------------ */

interface CoinMarket {
  priceUsd: number | null;
  change24h: number | null;
  sparkline: number[] | null;
}

const SOL_COIN_ID = "solana";
const SPARKLINE_POINTS = 7;

/** CoinGecko's 7-day sparkline is hourly (~168 points). Reduce it to one closing value per day, oldest first. */
function toDailySparkline(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  const series = raw.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (series.length < 2) return null;
  if (series.length <= SPARKLINE_POINTS) return series;
  const out: number[] = [];
  for (let i = 1; i <= SPARKLINE_POINTS; i++) {
    out.push(series[Math.round((i * series.length) / SPARKLINE_POINTS) - 1]);
  }
  return out;
}

function fetchCoinMarkets(): Promise<Entry<Record<string, CoinMarket>>> {
  const ids = uniqueMints([
    ...TOKENIZED_ASSETS.map((a) => a.coingeckoId ?? ""),
    SOL_COIN_ID,
  ]);
  const ttl = Math.min(priceTtlMs(), COIN_MARKETS_MAX_TTL_MS);
  return cached(`coins-markets:${ids.join(",")}`, ttl, async () => {
    const json = await cgFetch<unknown>(
      `/coins/markets?vs_currency=usd&ids=${ids.join(",")}&sparkline=true&price_change_percentage=24h&per_page=250`,
      { keyRequired: false }
    );
    if (!Array.isArray(json)) throw new CoinGeckoError("upstream", "unexpected /coins/markets shape");
    const out: Record<string, CoinMarket> = {};
    for (const row of json) {
      if (!isRecord(row) || typeof row.id !== "string") continue;
      const sparkline = isRecord(row.sparkline_in_7d) ? row.sparkline_in_7d.price : null;
      out[row.id] = {
        priceUsd: num(row.current_price),
        change24h: num(row.price_change_percentage_24h),
        sparkline: toDailySparkline(sparkline),
      };
    }
    return out;
  });
}

export interface SolPrice {
  priceUsd: number;
  /** When CoinGecko was asked for this price (ms since epoch) */
  fetchedAt: number;
}

/**
 * Live SOL price with its fetch time. Refetches (one batched, cached call) when the cached
 * value is older than 60s, and returns null rather than a price older than 90 seconds,
 * so it is always safe for sizing a purchase. Never a made-up number.
 */
export async function fetchSolPrice(): Promise<SolPrice | null> {
  try {
    const entry = await fetchCoinMarkets();
    if (Date.now() - entry.fetchedAt > SOL_PRICE_MAX_AGE_MS) return null; // stale fallback: refuse
    const price = entry.value[SOL_COIN_ID]?.priceUsd ?? null;
    return price !== null && price > 0 ? { priceUsd: price, fetchedAt: entry.fetchedAt } : null;
  } catch {
    return null;
  }
}

/** Live SOL price in USD (at most 90 seconds old), or null when it can't be fetched. */
export async function fetchSolPriceUsd(): Promise<number | null> {
  return (await fetchSolPrice())?.priceUsd ?? null;
}

/* ------------------------------------------------------------------ */
/* RWA reference prices (one call)                                     */
/* ------------------------------------------------------------------ */

/**
 * CoinGecko's price for the real-world asset each token tracks (GET /rwas/markets),
 * keyed by RWA id. Per the CoinGecko docs this is the aggregated price across all
 * tokenized versions of that asset, i.e. CoinGecko's market-wide reference for it.
 */
function fetchRwaReferencePrices(): Promise<Entry<Record<string, number>>> {
  const ids = uniqueMints(Object.values(RWA_REFERENCE_IDS));
  return cached(`rwas-markets:${ids.join(",")}`, priceTtlMs(), async () => {
    const json = await cgFetch<unknown>(`/rwas/markets?ids=${ids.join(",")}&per_page=250`, {
      keyRequired: false,
    });
    if (!Array.isArray(json)) throw new CoinGeckoError("upstream", "unexpected /rwas/markets shape");
    const out: Record<string, number> = {};
    for (const row of json) {
      if (!isRecord(row) || typeof row.id !== "string") continue;
      const market = isRecord(row.tokenized_market_data) ? row.tokenized_market_data : {};
      const price = num(market.current_price);
      if (price !== null && price > 0) out[row.id] = price;
    }
    return out;
  });
}

/* ------------------------------------------------------------------ */
/* Tokenized stocks market                                             */
/* ------------------------------------------------------------------ */

export interface TokenizedStocksMarket {
  assets: StockMarketItem[];
  pricingAvailable: boolean;
  pricingMessage?: string;
}

/**
 * Live market data for our curated tokenized stocks / ETF / gold.
 * Costs at most 3 CoinGecko calls per cache window (default 60s) no matter how many visitors.
 */
export async function fetchTokenizedStocksMarket(): Promise<TokenizedStocksMarket> {
  const mints = TOKENIZED_ASSETS.map((a) => a.mint);
  const [onchainResult, coinsResult, rwaResult, multiplierResult] = await Promise.allSettled([
    fetchSolanaOnchainPrices(mints),
    fetchCoinMarkets(),
    fetchRwaReferencePrices(),
    fetchUiAmountMultipliers(mints), // one Solana RPC call, cached for an hour
  ]);
  const multipliers = multiplierResult.status === "fulfilled" ? multiplierResult.value : {};

  const onchain = onchainResult.status === "fulfilled" ? onchainResult.value : null;
  const coins = coinsResult.status === "fulfilled" ? coinsResult.value : null;
  const rwas = rwaResult.status === "fulfilled" ? rwaResult.value.value : {};
  const nowIso = new Date().toISOString();

  const assets: StockMarketItem[] = TOKENIZED_ASSETS.map((asset) => {
    const live = onchain?.prices[asset.mint];
    const coin = asset.coingeckoId ? coins?.value[asset.coingeckoId] : undefined;

    let priceUsd: number | null = null;
    let change24h: number | null = null;
    let priceSource: PriceSource = "unavailable";
    let updatedAt = nowIso;

    if (live) {
      priceUsd = live.priceUsd;
      change24h = live.change24h ?? coin?.change24h ?? null;
      priceSource = "coingecko-onchain";
      updatedAt = new Date(live.fetchedAt).toISOString();
    } else if (coin && coin.priceUsd !== null && coin.priceUsd > 0 && coins) {
      // CoinGecko's own listing for this exact token, used when the onchain endpoint can't be reached.
      priceUsd = coin.priceUsd;
      change24h = coin.change24h;
      priceSource = "coingecko-simple";
      updatedAt = new Date(coins.fetchedAt).toISOString();
    }

    const rwaId = RWA_REFERENCE_IDS[asset.symbol];
    const referencePriceUsd = rwaId ? (rwas[rwaId] ?? null) : null;
    const premiumPct =
      priceUsd !== null && referencePriceUsd !== null
        ? ((priceUsd - referencePriceUsd) / referencePriceUsd) * 100
        : null;

    return {
      ...asset,
      priceUsd,
      change24h,
      priceSource,
      liquidityUsd: live?.liquidityUsd ?? null,
      volume24hUsd: live?.volume24hUsd ?? null,
      referencePriceUsd,
      premiumPct,
      uiAmountMultiplier: multipliers[asset.mint] ?? null,
      sparkline: coin?.sparkline ?? null,
      updatedAt,
    };
  });

  const pricingAvailable = assets.some((a) => a.category !== "Stablecoin" && a.priceUsd !== null);
  let pricingMessage: string | undefined;
  if (!pricingAvailable) {
    const failure: CoinGeckoFailure | undefined =
      onchain?.failure ??
      (coinsResult.status === "rejected" ? failureKind(coinsResult.reason) : undefined);
    pricingMessage = pricingMessageFor(failure);
  }

  return { assets, pricingAvailable, pricingMessage };
}
