import { NextRequest, NextResponse } from "next/server";
import { enrichTokenNames, priceAndClassifyHoldings } from "@/lib/dust-scan";
import { clientIp, devDetail, rateLimit } from "@/lib/http";
import { DEMO_WALLET_ADDRESS, DEMO_WALLET_HOLDINGS } from "@/lib/demo-wallet";
import {
  DEFAULT_MAX_DUST_USD,
  InvalidAddressError,
  RawSplHolding,
  fetchWalletSplHoldings,
} from "@/lib/solana";
import type { ApiError, DustResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Most tokens priced per scan (10 CoinGecko calls on the Demo tier, 3 on paid tiers). */
const MAX_PRICED_TOKENS = 300;
/** Real names/logos are looked up for this many tokens, most valuable first. */
const MAX_ENRICHED_TOKENS = 60;

/**
 * Per-visitor limits. A real wallet scan can cost up to 10 CoinGecko calls on the Demo tier,
 * and the app only scans on connect, on "scan again" and once after a sweep, so 10 a minute
 * is far more than a person needs. The demo wallet is a fixed list of coins served from the
 * shared price cache (at most one CoinGecko call per cache window however many visitors),
 * so it only needs a loose limit.
 */
const SCANS_PER_MINUTE = 10;
const DEMO_SCANS_PER_MINUTE = 60;

function fail(status: number, body: ApiError) {
  return NextResponse.json(body, { status });
}

function parseMaxDustUsd(raw: string | null): number {
  const value = Number(raw);
  if (raw === null || raw.trim() === "" || !Number.isFinite(value)) return DEFAULT_MAX_DUST_USD;
  return Math.min(Math.max(value, 1), 10_000);
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const addressParam = (searchParams.get("address") ?? "").trim();
  const demo = searchParams.get("demo") === "true" || addressParam === DEMO_WALLET_ADDRESS;
  const maxDustUsd = parseMaxDustUsd(searchParams.get("maxDustUsd"));

  const limit = demo
    ? rateLimit(`dust-demo:${clientIp(request)}`, DEMO_SCANS_PER_MINUTE, 60_000)
    : rateLimit(`dust:${clientIp(request)}`, SCANS_PER_MINUTE, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "That's a lot of wallet checks in a short time. Please wait a minute and try again.",
      } satisfies ApiError,
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }

  let holdings: RawSplHolding[];
  if (demo) {
    holdings = DEMO_WALLET_HOLDINGS;
  } else {
    if (!addressParam) {
      return fail(400, { error: "Please connect a wallet or enter a wallet address.", code: "BAD_REQUEST" });
    }
    try {
      holdings = await fetchWalletSplHoldings(addressParam);
    } catch (error) {
      if (error instanceof InvalidAddressError) {
        return fail(400, { error: error.message, code: "BAD_REQUEST" });
      }
      return fail(502, {
        error: "We couldn't read this wallet right now. Please try again in a moment.",
        code: "UPSTREAM",
        ...devDetail(error),
      });
    }
  }

  try {
    // Demo holdings go through exactly the same live pricing path as a real wallet.
    const { tokens, pricing } = await priceAndClassifyHoldings(holdings, {
      maxDustUsd,
      maxPricedTokens: MAX_PRICED_TOKENS,
    });

    // Real symbol / name / logo for the tokens that matter most (cached for hours server-side).
    await enrichTokenNames(tokens, MAX_ENRICHED_TOKENS);

    const sweepable = tokens.filter((t) => t.status === "sweepable");
    const body: DustResponse = {
      address: demo ? DEMO_WALLET_ADDRESS : addressParam,
      demo,
      tokens,
      summary: {
        totalTokens: tokens.length,
        sweepableCount: sweepable.length,
        deadCount: tokens.filter((t) => t.status === "dead").length,
        sweepableTotalUsd: Number(sweepable.reduce((sum, t) => sum + t.valueUsd, 0).toFixed(2)),
      },
      pricingAvailable: pricing.pricingAvailable,
      ...(pricing.pricingMessage ? { pricingMessage: pricing.pricingMessage } : {}),
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(502, {
      error: "We couldn't check this wallet's tokens right now. Please try again in a moment.",
      code: "UPSTREAM",
      ...devDetail(error),
    });
  }
}
