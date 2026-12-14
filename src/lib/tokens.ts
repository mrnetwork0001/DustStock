import type { AssetCategory, TokenizedAsset } from "./types";

export type { AssetCategory, TokenizedAsset };

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/**
 * Dollar-pegged coins people hold on purpose. They are never treated as leftover dust,
 * however small the balance. Mints checked against Jupiter's verified list on 2026-12-14.
 */
export const DIGITAL_DOLLAR_MINTS: ReadonlySet<string> = new Set([
  USDC_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
]);

/**
 * Staked SOL people hold on purpose because it earns staking rewards. Never treated as
 * leftover dust, however small the balance. Each mint was checked on 2026-12-14 against
 * Jupiter's token search (lite-api.jup.ag/tokens/v2/search): isVerified true, expected symbol.
 */
export const STAKED_SOL_MINTS: ReadonlySet<string> = new Set([
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", // JupSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", // INF
]);

/**
 * Every Backed xStock mint starts with the vanity prefix "Xs", including the many we don't
 * list. Anything with that prefix is treated as a tokenized stock and never swept.
 */
export function looksLikeXStockMint(mint: string): boolean {
  return mint.startsWith("Xs");
}

export const TOKEN_PROGRAM_ADDRESS = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ADDRESS = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const xStockLogo = (symbol: string) =>
  `https://xstocks-metadata.backed.fi/logos/tokens/${symbol}.png`;

/**
 * Curated tokenized stocks / ETFs / gold on Solana.
 *
 * Mints verified on mainnet (Dec 2026): all xStocks are Token-2022, 8 decimals and on
 * Jupiter's verified list. `coingeckoId` values were cross-checked against the Solana
 * contract address CoinGecko lists for each coin.
 *
 * There are deliberately NO prices in this file. Every price comes live from CoinGecko.
 */
export const TOKENIZED_ASSETS: TokenizedAsset[] = [
  {
    symbol: "SPYx",
    name: "S&P 500 xStock",
    underlying: "SPY",
    category: "ETF",
    description: "Tracks the 500 biggest U.S. companies in one token.",
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    decimals: 8,
    tokenProgram: "token-2022",
    coingeckoId: "sp500-xstock",
    iconUrl: xStockLogo("SPYx"),
    accentColor: "#10b981",
  },
  {
    symbol: "NVDAx",
    name: "NVIDIA xStock",
    underlying: "NVDA",
    category: "Stock",
    description: "Tracks the share price of NVIDIA, the AI chip maker.",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    decimals: 8,
    tokenProgram: "token-2022",
    coingeckoId: "nvidia-xstock",
    iconUrl: xStockLogo("NVDAx"),
    accentColor: "#22c55e",
  },
  {
    symbol: "AAPLx",
    name: "Apple xStock",
    underlying: "AAPL",
    category: "Stock",
    description: "Tracks the share price of Apple.",
    mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
    decimals: 8,
    tokenProgram: "token-2022",
    coingeckoId: "apple-xstock",
    iconUrl: xStockLogo("AAPLx"),
    accentColor: "#6366f1",
  },
  {
    symbol: "TSLAx",
    name: "Tesla xStock",
    underlying: "TSLA",
    category: "Stock",
    description: "Tracks the share price of Tesla.",
    mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    decimals: 8,
    tokenProgram: "token-2022",
    coingeckoId: "tesla-xstock",
    iconUrl: xStockLogo("TSLAx"),
    accentColor: "#ef4444",
  },
  {
    symbol: "METAx",
    name: "Meta xStock",
    underlying: "META",
    category: "Stock",
    description: "Tracks the share price of Meta, the company behind Facebook and Instagram.",
    mint: "Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu",
    decimals: 8,
    tokenProgram: "token-2022",
    coingeckoId: "meta-xstock",
    iconUrl: xStockLogo("METAx"),
    accentColor: "#0ea5e9",
  },
  {
    symbol: "GLDx",
    name: "Gold xStock",
    underlying: "GLD",
    category: "Commodity",
    description: "Tracks the price of gold through the world's largest gold fund.",
    mint: "Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re",
    decimals: 8,
    tokenProgram: "token-2022",
    coingeckoId: "gold-xstock",
    iconUrl: xStockLogo("GLDx"),
    accentColor: "#f59e0b",
  },
  {
    symbol: "USDC",
    name: "USD Coin",
    underlying: "USD",
    category: "Stablecoin",
    description: "Digital dollars. Always worth about $1, so your money stays steady.",
    mint: USDC_MINT,
    decimals: 6,
    tokenProgram: "spl-token",
    coingeckoId: "usd-coin",
    iconUrl:
      "https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png",
    accentColor: "#3b82f6",
  },
];

/**
 * CoinGecko RWA ("real world asset") IDs for the thing each token tracks, used with
 * GET /rwas/markets to get a reference price. Keyed by our token symbol.
 */
export const RWA_REFERENCE_IDS: Record<string, string> = {
  SPYx: "spdr-s-p-500-etf-trust",
  NVDAx: "nvidia",
  AAPLx: "apple",
  TSLAx: "tesla",
  METAx: "meta-platforms",
  GLDx: "spdr-gold-shares",
};

/** Finds an asset by symbol (case-insensitive, "NVDA" also matches "NVDAx") or by mint. */
export function findTokenizedAsset(symbolOrMint: string): TokenizedAsset | undefined {
  const raw = (symbolOrMint ?? "").trim();
  if (!raw) return undefined;
  const byMint = TOKENIZED_ASSETS.find((a) => a.mint === raw);
  if (byMint) return byMint;
  const q = raw.toLowerCase();
  return (
    TOKENIZED_ASSETS.find((a) => a.symbol.toLowerCase() === q) ??
    TOKENIZED_ASSETS.find((a) => a.underlying.toLowerCase() === q && a.category !== "Stablecoin")
  );
}

const TOKENIZED_MINTS = new Set(TOKENIZED_ASSETS.map((a) => a.mint));

export function isTokenizedAssetMint(mint: string): boolean {
  return TOKENIZED_MINTS.has(mint);
}
