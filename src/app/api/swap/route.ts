import { NextRequest, NextResponse } from "next/server";
import { clientIp, devDetail, rateLimit } from "@/lib/http";
import {
  DEFAULT_SLIPPAGE_BPS,
  JupiterApiError,
  JupiterNoRouteError,
  MAX_PRICE_IMPACT_FRACTION,
  SWEEP_MAX_SLIPPAGE_BPS,
  buildJupiterSwapTransaction,
  getJupiterQuote,
  getPriceImpactFraction,
} from "@/lib/jupiter";
import { parseSolanaAddress } from "@/lib/solana";
import { SOL_MINT, USDC_MINT } from "@/lib/tokens";
import type { ApiError, SwapRequest, SwapResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Highest price tolerance a caller may ask for (5%). */
const MAX_SLIPPAGE_BPS = 500;
/** Per-visitor limit so the keyless Jupiter host isn't hammered through this route. */
const RATE_LIMIT_REQUESTS = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;
/** u64 max: token amounts on Solana can't be larger than this */
const MAX_U64 = BigInt("18446744073709551615");

function fail(status: number, body: ApiError) {
  return NextResponse.json(body, { status });
}

function badRequest(error: string) {
  return fail(400, { error, code: "BAD_REQUEST" });
}

export async function POST(request: NextRequest) {
  const limit = rateLimit(`swap:${clientIp(request)}`, RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_MS);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "You're going a little fast. Please wait a moment and try again." } satisfies ApiError,
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  let body: Partial<SwapRequest>;
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Partial<SwapRequest>;
  } catch {
    return badRequest("We couldn't read that request. Please try again.");
  }

  const quoteOnly = body.quoteOnly === true;

  // Everything sent upstream is the parsed, canonical base58 form (trimmed), never the raw input.
  const inputKey = parseSolanaAddress(body.inputMint);
  const outputKey = parseSolanaAddress(body.outputMint);
  if (!inputKey || !outputKey) {
    return badRequest("One of the tokens in this trade isn't valid.");
  }
  const inputMint = inputKey.toBase58();
  const outputMint = outputKey.toBase58();
  if (inputMint === outputMint) {
    return badRequest("You already hold this token. Pick a different one to trade into.");
  }

  // Accept a string (preferred) or a safe integer number for the raw amount.
  const amount =
    typeof body.amount === "number" && Number.isSafeInteger(body.amount) ? String(body.amount) : body.amount;
  if (typeof amount !== "string" || !/^\d{1,20}$/.test(amount) || BigInt(amount) <= BigInt(0) || BigInt(amount) > MAX_U64) {
    return badRequest("The amount to trade must be a whole number greater than zero.");
  }

  // A "sweep" sells a long-tail token; buying with SOL or USDC is a plain purchase.
  const isSweep = inputMint !== SOL_MINT && inputMint !== USDC_MINT;
  let slippageBps = isSweep ? SWEEP_MAX_SLIPPAGE_BPS : DEFAULT_SLIPPAGE_BPS;
  if (body.slippageBps !== undefined && body.slippageBps !== null) {
    const value = Number(body.slippageBps);
    if (!Number.isInteger(value) || value < 1 || value > MAX_SLIPPAGE_BPS) {
      return badRequest("The price tolerance setting isn't valid.");
    }
    slippageBps = value;
  }

  const userKey = parseSolanaAddress(body.userPublicKey);
  if (!quoteOnly && !userKey) {
    return badRequest("Connect your wallet first so we know where to send your tokens.");
  }

  try {
    const quote = await getJupiterQuote({
      inputMint,
      outputMint,
      amount,
      slippageBps,
    });

    // Hard cap, applied to previews and real builds alike: nothing is built above it.
    const impact = getPriceImpactFraction(quote);
    if (impact !== null && impact > MAX_PRICE_IMPACT_FRACTION) {
      return fail(422, {
        error: "This trade is too large for the amount available, so you'd get a poor price.",
        code: "PRICE_IMPACT",
      });
    }

    const response: SwapResponse = {
      quote: {
        inAmount: quote.inAmount,
        outAmount: quote.outAmount,
        priceImpactPct: String(quote.priceImpactPct ?? "0"),
        viaMints: routeViaMints(quote.routePlan, inputMint, outputMint),
      },
    };

    if (!quoteOnly && userKey) {
      const built = await buildJupiterSwapTransaction({
        quoteResponse: quote,
        userPublicKey: userKey.toBase58(),
        // Sweeps: Jupiter picks the smallest slippage that works, never above the cap.
        ...(isSweep ? { dynamicSlippageMaxBps: slippageBps } : {}),
      });
      response.swapTransaction = built.swapTransaction;
      if (built.lastValidBlockHeight !== undefined) response.lastValidBlockHeight = built.lastValidBlockHeight;
    }

    return NextResponse.json(response, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof JupiterNoRouteError) {
      return fail(422, { error: error.userMessage, code: "NO_ROUTE", ...devDetail(error) });
    }
    if (error instanceof JupiterApiError) {
      return fail(502, { error: error.userMessage, code: "UPSTREAM", ...devDetail(error) });
    }
    return fail(502, {
      error: "We couldn't prepare this trade right now. Please try again in a moment.",
      code: "UPSTREAM",
      ...devDetail(error),
    });
  }
}

/** Every mint a Jupiter route touches between the coin sold and the one bought. */
function routeViaMints(routePlan: unknown, inputMint: string, outputMint: string): string[] {
  const seen = new Set<string>();
  if (Array.isArray(routePlan)) {
    for (const hop of routePlan) {
      const info = (hop as { swapInfo?: { inputMint?: unknown; outputMint?: unknown } } | null)?.swapInfo;
      for (const m of [info?.inputMint, info?.outputMint]) {
        if (typeof m === "string" && m !== inputMint && m !== outputMint) seen.add(m);
      }
    }
  }
  return [...seen];
}
