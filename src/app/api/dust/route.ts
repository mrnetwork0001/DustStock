import { NextRequest, NextResponse } from "next/server";
import { fetchSolanaOnchainPrices, fetchSolanaTokenInfo } from "@/lib/coingecko";
import { devDetail } from "@/lib/http";
import { DEMO_WALLET_ADDRESS, DEMO_WALLET_HOLDINGS } from "@/lib/demo-wallet";
import {
  DEFAULT_MAX_DUST_USD,
  InvalidAddressError,
  RawSplHolding,
  classifyTokenStatus,
  fetchWalletSplHoldings,
} from "@/lib/solana";
import { TOKENIZED_ASSETS } from "@/lib/tokens";
import type { ApiError, DustResponse, ScannedDustToken } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Most tokens priced per scan (10 CoinGecko calls on the Demo tier, 3 on paid tiers). */
const MAX_PRICED_TOKENS = 300;
/** Real names/logos are looked up for this many tokens, most valuable first. */
const MAX_ENRICHED_TOKENS = 60;

const KNOWN_ASSETS = new Map(TOKENIZED_ASSETS.map((a) => [a.mint, a]));

function shortMint(mint: string): string {
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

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
    const toPrice = holdings.slice(0, MAX_PRICED_TOKENS);
    const notChecked = new Set(holdings.slice(MAX_PRICED_TOKENS).map((h) => h.mint));
    const pricing = await fetchSolanaOnchainPrices(toPrice.map((h) => h.mint));
    const failed = new Set(pricing.failedMints);

    const tokens: ScannedDustToken[] = holdings.map((h) => {
      const live = pricing.prices[h.mint];
      const known = KNOWN_ASSETS.get(h.mint);
      const priceUsd = live ? live.priceUsd : null;
      const valueUsd = priceUsd !== null ? h.balance * priceUsd : 0;
      const liquidityUsd = live?.liquidityUsd ?? null;

      const verdict = classifyTokenStatus({
        mint: h.mint,
        priceUsd,
        valueUsd,
        liquidityUsd,
        maxDustUsd,
      });
      const status = verdict.status;
      let statusReason = verdict.statusReason;
      // "We couldn't check" is not the same as "this token is worthless": say so honestly.
      if (status === "dead" && priceUsd === null) {
        if (failed.has(h.mint)) statusReason = "We couldn't check this token's price right now.";
        else if (notChecked.has(h.mint)) {
          statusReason = "Not checked: this wallet holds more tokens than we can price at once.";
        }
      }

      return {
        mint: h.mint,
        symbol: known?.symbol ?? shortMint(h.mint),
        name: known?.name ?? `Unknown token (${shortMint(h.mint)})`,
        imageUrl: known?.iconUrl ?? null,
        balance: h.balance,
        rawAmount: h.rawAmount,
        decimals: h.decimals,
        tokenProgram: h.tokenProgram,
        priceUsd,
        valueUsd,
        change24h: live?.change24h ?? null,
        liquidityUsd,
        status,
        ...(statusReason ? { statusReason } : {}),
      };
    });

    tokens.sort((a, b) => b.valueUsd - a.valueUsd);

    // Real symbol / name / logo for the tokens that matter most (cached for hours server-side).
    const toEnrich = tokens
      .filter((t) => !KNOWN_ASSETS.has(t.mint))
      .slice(0, MAX_ENRICHED_TOKENS)
      .map((t) => t.mint);
    if (toEnrich.length > 0) {
      const info = await fetchSolanaTokenInfo(toEnrich);
      for (const token of tokens) {
        const meta = info[token.mint];
        if (!meta) continue;
        token.symbol = meta.symbol;
        token.name = meta.name;
        token.imageUrl = meta.imageUrl;
      }
    }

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
