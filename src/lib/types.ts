/**
 * Shared data contract between the server (src/lib, src/app/api) and the UI (src/components).
 *
 * Rule that every field here follows: a number is either real data from a live source,
 * or it is `null`. Nothing is ever filled in with a hardcoded/estimated price.
 */

export type AssetCategory = "Stock" | "ETF" | "Commodity" | "Stablecoin";

export interface TokenizedAsset {
  symbol: string;
  name: string;
  /** Ticker of the real-world asset this token tracks, e.g. "NVDA" */
  underlying: string;
  category: AssetCategory;
  /** Plain-English, jargon-free one-liner */
  description: string;
  /** Solana mint address (verified on mainnet + Jupiter verified list) */
  mint: string;
  decimals: number;
  /** "spl-token" (classic) or "token-2022" */
  tokenProgram: "spl-token" | "token-2022";
  /** CoinGecko coin ID, when one exists */
  coingeckoId?: string;
  /** Absolute https URL of a logo */
  iconUrl: string;
  accentColor: string;
}

export type PriceSource = "coingecko-onchain" | "coingecko-simple" | "unavailable";

export interface StockMarketItem extends TokenizedAsset {
  /** Live token price on Solana from CoinGecko. null = unavailable (never a made-up number) */
  priceUsd: number | null;
  change24h: number | null;
  priceSource: PriceSource;
  /** Total USD liquidity across Solana pools for this token (CoinGecko onchain) */
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  /** Price of the real-world reference asset, if CoinGecko provides one */
  referencePriceUsd: number | null;
  /** (priceUsd - referencePriceUsd) / referencePriceUsd * 100 */
  premiumPct: number | null;
  /**
   * Token-2022 "scaled UI amount" multiplier read from the mint on-chain (1 when none).
   * Wallets show rawAmount / 10^decimals * uiAmountMultiplier. null = could not be read.
   */
  uiAmountMultiplier: number | null;
  /** 7 daily-ish closing prices, oldest first, if available */
  sparkline: number[] | null;
  updatedAt: string;
}

export interface MarketHoursStatus {
  wallStreetOpen: boolean;
  label: string;
  sublabel: string;
}

/** GET /api/stocks */
export interface StocksResponse {
  assets: StockMarketItem[];
  marketStatus: MarketHoursStatus;
  /** Live SOL price from CoinGecko, null if unavailable */
  solPriceUsd: number | null;
  /** ISO time CoinGecko data for solPriceUsd was fetched; null when solPriceUsd is null */
  solPriceFetchedAt: string | null;
  /** false when CoinGecko could not be reached or no API key is configured */
  pricingAvailable: boolean;
  /** Human-readable reason shown to the user when pricingAvailable is false */
  pricingMessage?: string;
  attribution: { provider: string; url: string };
}

export type DustStatus = "sweepable" | "dead" | "core";

export interface ScannedDustToken {
  mint: string;
  /** Real symbol/name from CoinGecko token info; falls back to a shortened mint */
  symbol: string;
  name: string;
  imageUrl: string | null;
  balance: number;
  /** Raw integer amount as a string (base units) */
  rawAmount: string;
  decimals: number;
  tokenProgram: "spl-token" | "token-2022";
  priceUsd: number | null;
  valueUsd: number;
  change24h: number | null;
  /** Pool liquidity in USD for this token, if known */
  liquidityUsd: number | null;
  status: DustStatus;
  /** Plain-English reason for the status, e.g. "No active market found" */
  statusReason?: string;
}

/** GET /api/dust?address=<pubkey> | ?demo=true */
export interface DustResponse {
  address: string;
  demo: boolean;
  tokens: ScannedDustToken[];
  summary: {
    totalTokens: number;
    sweepableCount: number;
    deadCount: number;
    sweepableTotalUsd: number;
  };
  pricingAvailable: boolean;
  pricingMessage?: string;
}

/** POST /api/swap request body */
export interface SwapRequest {
  inputMint: string;
  outputMint: string;
  /** Raw integer amount of the input token (base units) */
  amount: string;
  /** Required unless quoteOnly is true */
  userPublicKey?: string;
  slippageBps?: number;
  /** true = return only the Jupiter quote, build no transaction (used for previews + demo mode) */
  quoteOnly?: boolean;
}

export interface SwapQuoteSummary {
  inAmount: string;
  /** Raw integer amount of the output token (base units) */
  outAmount: string;
  priceImpactPct: string;
  /** Mints the route passes through on the way (not the coin sold, not the one bought) */
  viaMints?: string[];
}

/** POST /api/swap success response */
export interface SwapResponse {
  quote: SwapQuoteSummary;
  /** base64 serialized VersionedTransaction; absent when quoteOnly */
  swapTransaction?: string;
  lastValidBlockHeight?: number;
}

/** Any API route error response */
export interface ApiError {
  /** Plain-English message safe to show to a user */
  error: string;
  code?:
    | "NO_ROUTE"
    | "BAD_REQUEST"
    | "UPSTREAM"
    | "PRICING_UNAVAILABLE"
    /** The trade would move the price too much (server hard cap); nothing was built */
    | "PRICE_IMPACT";
  detail?: string;
}
