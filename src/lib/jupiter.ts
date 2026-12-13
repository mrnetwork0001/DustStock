/**
 * Jupiter Swap API client (quote + swap transaction builder).
 * Default host is the keyless lite-api; the old quote-api.jup.ag/v6 host is retired.
 */

export interface JupiterQuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold?: string;
  swapMode?: string;
  slippageBps?: number;
  priceImpactPct: string;
  routePlan: unknown[];
  /** Jupiter returns more fields; they must be passed back untouched to /swap */
  [key: string]: unknown;
}

export interface JupiterQuoteParams {
  inputMint: string;
  outputMint: string;
  /** Raw integer amount of the input token (base units) */
  amount: string;
  slippageBps?: number;
}

/** Slippage for buying with SOL or USDC (deep, steady routes). */
export const DEFAULT_SLIPPAGE_BPS = 150;
/** Upper bound for sweeping long-tail tokens; Jupiter's dynamic slippage picks a value at or below this. */
export const SWEEP_MAX_SLIPPAGE_BPS = 300;
/** Hard server cap on price impact for /api/swap, as a fraction (0.15 = 15%). */
export const MAX_PRICE_IMPACT_FRACTION = 0.15;
/** Stricter cap for 1-click Blink purchases, as a fraction (0.02 = 2%). */
export const BLINK_MAX_PRICE_IMPACT_FRACTION = 0.02;
/** Most we will ever pay as a priority fee per transaction (0.0001 SOL), so fees can't eat the dust. */
export const MAX_PRIORITY_FEE_LAMPORTS = 100_000;
const DEFAULT_JUPITER_BASE = "https://lite-api.jup.ag/swap/v1";
const REQUEST_TIMEOUT_MS = 15_000;

/** Jupiter has no way to trade this pair/amount right now. Map to HTTP 422 + code "NO_ROUTE". */
export class JupiterNoRouteError extends Error {
  /** Plain-English, safe to show to a user */
  readonly userMessage = "This token can't be traded right now. Try a different token or amount.";
  constructor(public readonly errorCode?: string, detail?: string) {
    super(detail ? `Jupiter has no route: ${detail}` : "Jupiter has no route");
    this.name = "JupiterNoRouteError";
  }
}

/** Jupiter could not be reached or answered with an unexpected error. Map to HTTP 502 + code "UPSTREAM". */
export class JupiterApiError extends Error {
  readonly userMessage = "The trading service is busy right now. Please try again in a moment.";
  constructor(public readonly status: number | null, detail: string) {
    super(`Jupiter request failed${status ? ` (${status})` : ""}: ${detail}`);
    this.name = "JupiterApiError";
  }
}

/**
 * Price impact of a quote as a FRACTION (0.0286 = 2.86%).
 * Verified live against lite-api: Jupiter's `priceImpactPct` is a fraction despite its name.
 * Returns null when Jupiter didn't send a usable number.
 */
export function getPriceImpactFraction(quote: { priceImpactPct?: unknown }): number | null {
  const raw = quote?.priceImpactPct;
  if (raw === null || raw === undefined || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.abs(value) : null;
}

function jupiterBase(): string {
  const override = (process.env.JUPITER_API_BASE ?? "").trim().replace(/\/+$/, "");
  // Ignore the retired v6 host if it is still sitting in someone's old .env file.
  if (!override || override.includes("quote-api.jup.ag")) return DEFAULT_JUPITER_BASE;
  return override;
}

function jupiterHeaders(json = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (json) headers["Content-Type"] = "application/json";
  const apiKey = (process.env.JUPITER_API_KEY ?? "").trim();
  if (apiKey) headers["x-api-key"] = apiKey;
  return headers;
}

const NO_ROUTE_CODES = new Set([
  "NO_ROUTES_FOUND",
  "COULD_NOT_FIND_ANY_ROUTE",
  "TOKEN_NOT_TRADABLE",
  "ROUTE_PLAN_DOES_NOT_CONSUME_ALL_THE_AMOUNT",
  "CANNOT_COMPUTE_OTHER_AMOUNT_THRESHOLD",
]);

async function jupiterRequest<T>(path: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${jupiterBase()}${path}`, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new JupiterApiError(null, error instanceof Error ? error.message : String(error));
  }

  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  if (!res.ok) {
    const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const errorCode = typeof record.errorCode === "string" ? record.errorCode : undefined;
    const message = typeof record.error === "string" ? record.error : text.slice(0, 300);
    if ((errorCode && NO_ROUTE_CODES.has(errorCode)) || /no routes? found|not tradable/i.test(message)) {
      throw new JupiterNoRouteError(errorCode, message);
    }
    throw new JupiterApiError(res.status, message || res.statusText);
  }
  if (body === null) throw new JupiterApiError(res.status, "empty or invalid response");
  return body as T;
}

/** Gets the best swap quote. Throws JupiterNoRouteError when the pair/amount can't be traded. */
export async function getJupiterQuote(params: JupiterQuoteParams): Promise<JupiterQuoteResponse> {
  const qs = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amount,
    slippageBps: String(params.slippageBps ?? DEFAULT_SLIPPAGE_BPS),
    swapMode: "ExactIn",
  });
  const quote = await jupiterRequest<JupiterQuoteResponse>(`/quote?${qs.toString()}`, {
    method: "GET",
    headers: jupiterHeaders(),
  });
  if (!quote || typeof quote.outAmount !== "string" || !/^\d+$/.test(quote.outAmount)) {
    throw new JupiterApiError(200, "quote has no outAmount");
  }
  if (quote.outAmount === "0") throw new JupiterNoRouteError(undefined, "quote returns zero output");
  return quote;
}

/**
 * Builds an unsigned swap transaction (base64 VersionedTransaction) for the user's wallet to sign.
 * Token accounts for the output token (classic or Token-2022) are created by Jupiter as needed.
 */
export async function buildJupiterSwapTransaction(params: {
  quoteResponse: JupiterQuoteResponse;
  userPublicKey: string;
  /**
   * When set, Jupiter simulates the swap and picks the smallest slippage that works,
   * never above this many bps (used for sweeping long-tail tokens).
   */
  dynamicSlippageMaxBps?: number;
}): Promise<{ swapTransaction: string; lastValidBlockHeight?: number }> {
  const data = await jupiterRequest<Record<string, unknown>>("/swap", {
    method: "POST",
    headers: jupiterHeaders(true),
    body: JSON.stringify({
      quoteResponse: params.quoteResponse,
      userPublicKey: params.userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      ...(params.dynamicSlippageMaxBps
        ? { dynamicSlippage: { maxBps: params.dynamicSlippageMaxBps } }
        : {}),
      prioritizationFeeLamports: {
        priorityLevelWithMaxLamports: {
          maxLamports: MAX_PRIORITY_FEE_LAMPORTS,
          priorityLevel: "medium",
        },
      },
    }),
  });

  if (typeof data.swapTransaction !== "string" || data.swapTransaction.length === 0) {
    throw new JupiterApiError(200, "no swapTransaction in response");
  }
  const height = Number(data.lastValidBlockHeight);
  return {
    swapTransaction: data.swapTransaction,
    lastValidBlockHeight: Number.isFinite(height) && height > 0 ? height : undefined,
  };
}
