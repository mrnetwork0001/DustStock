/**
 * Shared "price and classify a wallet's coins" logic.
 *
 * Used by GET /api/dust (the in-app scan) and by the Sweep Blink
 * (src/app/api/actions/sweep/[symbol]/route.ts) so both apply exactly the same
 * pricing path and the same sweepable / dead / core classifier.
 *
 * No fallback prices: `priceUsd` is live CoinGecko data or null.
 */
import { fetchSolanaOnchainPrices, fetchSolanaTokenInfo, type OnchainPricesResult } from "./coingecko";
import { DEFAULT_MAX_DUST_USD, classifyTokenStatus, type RawSplHolding } from "./solana";
import { TOKENIZED_ASSETS } from "./tokens";
import type { ScannedDustToken } from "./types";

const KNOWN_ASSETS = new Map(TOKENIZED_ASSETS.map((a) => [a.mint, a]));

export function shortMint(mint: string): string {
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

export interface PriceHoldingsOptions {
  /** Holdings worth more than this are "core" (left alone). */
  maxDustUsd?: number;
  /** Only the first this-many holdings are priced; the rest are reported as not checked. */
  maxPricedTokens: number;
  /**
   * Extra mints to price in the same CoinGecko batch (e.g. the stock being bought),
   * so they don't cost a separate call. Their prices are in `pricing.prices`.
   */
  alsoPrice?: string[];
}

export interface PricedHoldings {
  /** Every holding, classified, most valuable first. */
  tokens: ScannedDustToken[];
  pricing: OnchainPricesResult;
  /** How many holdings were beyond `maxPricedTokens` and so were not priced. */
  notCheckedCount: number;
}

/**
 * Prices holdings through CoinGecko's onchain API (cached, batched) and classifies each one.
 * Symbols/names are placeholders (shortened mint) until `enrichTokenNames` is called.
 */
export async function priceAndClassifyHoldings(
  holdings: RawSplHolding[],
  options: PriceHoldingsOptions
): Promise<PricedHoldings> {
  const maxDustUsd = options.maxDustUsd ?? DEFAULT_MAX_DUST_USD;
  const toPrice = holdings.slice(0, options.maxPricedTokens);
  const notChecked = new Set(holdings.slice(options.maxPricedTokens).map((h) => h.mint));
  const pricing = await fetchSolanaOnchainPrices([
    ...toPrice.map((h) => h.mint),
    ...(options.alsoPrice ?? []),
  ]);
  const failed = new Set(pricing.failedMints);

  const tokens: ScannedDustToken[] = holdings.map((h) => {
    // A holding beyond the cap is never priced here, even if its price happens to be cached.
    const live = notChecked.has(h.mint) ? undefined : pricing.prices[h.mint];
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
  return { tokens, pricing, notCheckedCount: notChecked.size };
}

/**
 * Fills in the real symbol / name / logo (cached for hours server-side) for the first
 * `limit` of the given tokens that aren't one of our own curated assets. Mutates in place.
 */
export async function enrichTokenNames(tokens: ScannedDustToken[], limit: number): Promise<void> {
  const toEnrich = tokens
    .filter((t) => !KNOWN_ASSETS.has(t.mint))
    .slice(0, limit)
    .map((t) => t.mint);
  if (toEnrich.length === 0) return;
  const info = await fetchSolanaTokenInfo(toEnrich);
  for (const token of tokens) {
    const meta = info[token.mint];
    if (!meta) continue;
    token.symbol = meta.symbol;
    token.name = meta.name;
    token.imageUrl = meta.imageUrl;
  }
}
