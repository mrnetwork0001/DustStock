import { Connection, PublicKey } from "@solana/web3.js";
import {
  SOL_MINT,
  TOKEN_2022_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
  DIGITAL_DOLLAR_MINTS,
  STAKED_SOL_MINTS,
  isTokenizedAssetMint,
  looksLikeXStockMint,
} from "./tokens";
import type { DustStatus, MarketHoursStatus, ScannedDustToken } from "./types";

export type { DustStatus, MarketHoursStatus, ScannedDustToken };

const TOKEN_PROGRAM_ID = new PublicKey(TOKEN_PROGRAM_ADDRESS);
const TOKEN_2022_PROGRAM_ID = new PublicKey(TOKEN_2022_PROGRAM_ADDRESS);
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/* ------------------------------------------------------------------ */
/* Connection + address validation                                     */
/* ------------------------------------------------------------------ */

export function getSolanaRpcUrl(): string {
  // SOLANA_RPC_URL (server-only) wins so a paid RPC key never has to be public.
  return (
    process.env.SOLANA_RPC_URL?.trim() ||
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    "https://api.mainnet-beta.solana.com"
  );
}

export function getSolanaConnection(): Connection {
  return new Connection(getSolanaRpcUrl(), "confirmed");
}

/** Returns a PublicKey for a valid base58 Solana address, or null. Never throws. */
export function parseSolanaAddress(address: unknown): PublicKey | null {
  if (typeof address !== "string") return null;
  const trimmed = address.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return null;
  try {
    return new PublicKey(trimmed);
  } catch {
    return null;
  }
}

export function isValidSolanaAddress(address: unknown): boolean {
  return parseSolanaAddress(address) !== null;
}

/** Thrown for a wallet address that isn't a valid Solana address. Map to HTTP 400. */
export class InvalidAddressError extends Error {
  constructor() {
    super("That doesn't look like a valid Solana wallet address. Please check it and try again.");
    this.name = "InvalidAddressError";
  }
}

/* ------------------------------------------------------------------ */
/* Wallet scan (classic SPL Token + Token-2022)                        */
/* ------------------------------------------------------------------ */

export interface RawSplHolding {
  mint: string;
  balance: number;
  /** Raw integer amount (base units) as a string */
  rawAmount: string;
  decimals: number;
  tokenProgram: "spl-token" | "token-2022";
}

interface ParsedAccount {
  pubkey: PublicKey;
  holding: RawSplHolding;
  raw: bigint;
}

/**
 * All non-zero fungible token balances of a wallet, across BOTH token programs.
 * Throws InvalidAddressError for a bad address; RPC failures bubble up as normal errors.
 */
export async function fetchWalletSplHoldings(ownerAddress: string): Promise<RawSplHolding[]> {
  const owner = parseSolanaAddress(ownerAddress);
  if (!owner) throw new InvalidAddressError();

  const connection = getSolanaConnection();
  const programs = [
    { id: TOKEN_PROGRAM_ID, label: "spl-token" as const },
    { id: TOKEN_2022_PROGRAM_ID, label: "token-2022" as const },
  ];
  const responses = await Promise.all(
    programs.map((p) => connection.getParsedTokenAccountsByOwner(owner, { programId: p.id }))
  );

  const byMint = new Map<string, ParsedAccount[]>();
  responses.forEach((response, index) => {
    const program = programs[index];
    for (const item of response.value) {
      const data = item.account.data as { parsed?: { info?: Record<string, unknown> } };
      const info = data?.parsed?.info;
      const tokenAmount = info?.tokenAmount as
        | { amount?: string; decimals?: number; uiAmount?: number | null; uiAmountString?: string }
        | undefined;
      const mint = info?.mint;
      if (typeof mint !== "string" || !tokenAmount || typeof tokenAmount.amount !== "string") continue;
      if (info?.state === "frozen") continue; // frozen accounts can't be moved

      let raw: bigint;
      try {
        raw = BigInt(tokenAmount.amount);
      } catch {
        continue;
      }
      if (raw <= BigInt(0)) continue;

      const decimals = Number(tokenAmount.decimals ?? 0);
      if (decimals === 0 && raw === BigInt(1)) continue; // almost certainly an NFT, not dust

      const balance = Number(tokenAmount.uiAmountString ?? tokenAmount.uiAmount ?? 0);
      if (!Number.isFinite(balance) || balance <= 0) continue;

      const list = byMint.get(mint) ?? [];
      list.push({
        pubkey: item.pubkey,
        raw,
        holding: { mint, balance, rawAmount: raw.toString(), decimals, tokenProgram: program.label },
      });
      byMint.set(mint, list);
    }
  });

  const holdings: RawSplHolding[] = [];
  for (const [mint, accounts] of byMint) {
    if (accounts.length === 1) {
      holdings.push(accounts[0].holding);
      continue;
    }
    // Rare: several accounts for one mint. A swap spends from the wallet's standard
    // (associated) account, so report that one; otherwise the largest.
    let chosen = accounts.reduce((a, b) => (b.raw > a.raw ? b : a));
    try {
      const programId =
        accounts[0].holding.tokenProgram === "token-2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
      const [ata] = PublicKey.findProgramAddressSync(
        [owner.toBuffer(), programId.toBuffer(), new PublicKey(mint).toBuffer()],
        ASSOCIATED_TOKEN_PROGRAM_ID
      );
      chosen = accounts.find((a) => a.pubkey.equals(ata)) ?? chosen;
    } catch {
      // keep the largest
    }
    holdings.push(chosen.holding);
  }
  return holdings;
}

/* ------------------------------------------------------------------ */
/* Token-2022 "scaled UI amount" multipliers                           */
/* ------------------------------------------------------------------ */

interface MultiplierConfig {
  multiplier: number;
  newMultiplier: number;
  /** Unix seconds from which newMultiplier applies */
  effectiveAt: number;
}

interface MultiplierCache {
  key: string;
  fetchedAt: number;
  ok: boolean;
  /** null = mint has no scaled-UI-amount extension (multiplier 1) */
  configs: Record<string, MultiplierConfig | null>;
}

const MULTIPLIER_TTL_MS = 60 * 60_000;
const MULTIPLIER_FAILURE_TTL_MS = 60_000;
const multiplierStore = globalThis as unknown as {
  __dustStockMultipliers?: { cache?: MultiplierCache; inflight?: Promise<MultiplierCache> };
};
const multiplierState = (multiplierStore.__dustStockMultipliers ??= {});

async function loadMultipliers(mints: string[], key: string): Promise<MultiplierCache> {
  try {
    const connection = getSolanaConnection();
    // ONE RPC call for all mints.
    const response = await connection.getMultipleParsedAccounts(mints.map((m) => new PublicKey(m)));
    const configs: Record<string, MultiplierConfig | null> = {};
    mints.forEach((mint, index) => {
      const data = response.value[index]?.data as
        | { parsed?: { type?: string; info?: { extensions?: unknown } } }
        | undefined;
      if (!data || typeof data !== "object" || !("parsed" in data) || data.parsed?.type !== "mint") {
        return; // unreadable: left out, reported as null
      }
      const extensions = Array.isArray(data.parsed.info?.extensions) ? data.parsed.info.extensions : [];
      const scaled = extensions.find(
        (e: unknown) => (e as { extension?: string })?.extension === "scaledUiAmountConfig"
      ) as { state?: Record<string, unknown> } | undefined;
      if (!scaled) {
        configs[mint] = null;
        return;
      }
      const multiplier = Number(scaled.state?.multiplier);
      const newMultiplier = Number(scaled.state?.newMultiplier);
      const effectiveAt = Number(scaled.state?.newMultiplierEffectiveTimestamp);
      if (!Number.isFinite(multiplier) || multiplier <= 0) return;
      configs[mint] = {
        multiplier,
        newMultiplier: Number.isFinite(newMultiplier) && newMultiplier > 0 ? newMultiplier : multiplier,
        effectiveAt: Number.isFinite(effectiveAt) ? effectiveAt : 0,
      };
    });
    return { key, fetchedAt: Date.now(), ok: true, configs };
  } catch {
    return { key, fetchedAt: Date.now(), ok: false, configs: {} };
  }
}

/**
 * Current Token-2022 scaled-UI-amount multiplier per mint, read on-chain with a single
 * getMultipleAccounts call and cached for an hour.
 * Wallets display rawAmount / 10^decimals * multiplier.
 * 1 = no such extension; null = could not be read (never guessed).
 */
export async function fetchUiAmountMultipliers(mints: string[]): Promise<Record<string, number | null>> {
  const key = mints.join(",");
  let cache = multiplierState.cache;
  const maxAge = cache?.ok ? MULTIPLIER_TTL_MS : MULTIPLIER_FAILURE_TTL_MS;
  if (!cache || cache.key !== key || Date.now() - cache.fetchedAt >= maxAge) {
    multiplierState.inflight ??= loadMultipliers(mints, key).finally(() => {
      multiplierState.inflight = undefined;
    });
    const loaded = await multiplierState.inflight;
    // Keep the last good read if a refresh fails: multipliers only change on scheduled dates.
    if (loaded.ok || !cache?.ok || cache.key !== key) multiplierState.cache = loaded;
    else cache.fetchedAt = Date.now() - MULTIPLIER_TTL_MS + MULTIPLIER_FAILURE_TTL_MS;
    cache = multiplierState.cache;
  }

  const nowSeconds = Date.now() / 1000;
  const result: Record<string, number | null> = {};
  for (const mint of mints) {
    const config = cache && mint in cache.configs ? cache.configs[mint] : undefined;
    if (config === undefined) result[mint] = null;
    else if (config === null) result[mint] = 1;
    else result[mint] = nowSeconds >= config.effectiveAt ? config.newMultiplier : config.multiplier;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Dust classification                                                 */
/* ------------------------------------------------------------------ */

/** Below this a token is worth less than the network + trading fees to sell it. */
export const MIN_DUST_VALUE_USD = 0.5;
export const DEFAULT_MAX_DUST_USD = 25;
/** Below this much total pool liquidity a token can't realistically be sold. */
export const MIN_LIQUIDITY_USD = 500;

export interface ClassifyInput {
  mint: string;
  priceUsd: number | null;
  valueUsd: number;
  /** null/undefined = unknown (not treated as illiquid) */
  liquidityUsd?: number | null;
  maxDustUsd?: number;
}

export interface Classification {
  status: DustStatus;
  /** Plain-English reason, safe to show to a user */
  statusReason?: string;
}

export function classifyTokenStatus(input: ClassifyInput): Classification {
  const { mint, priceUsd, valueUsd, liquidityUsd } = input;
  const maxDustUsd = input.maxDustUsd ?? DEFAULT_MAX_DUST_USD;

  if (DIGITAL_DOLLAR_MINTS.has(mint)) {
    return { status: "core", statusReason: "Digital dollars, already steady. Left alone." };
  }
  if (mint === SOL_MINT) {
    return { status: "core", statusReason: "This is SOL, which pays your network fees. Left alone." };
  }
  if (isTokenizedAssetMint(mint)) {
    return { status: "core", statusReason: "Already one of your stocks. Left alone." };
  }
  if (looksLikeXStockMint(mint)) {
    return { status: "core", statusReason: "Looks like a tokenized stock. Left alone." };
  }
  if (STAKED_SOL_MINTS.has(mint)) {
    return { status: "core", statusReason: "Staked SOL, which is earning for you. Left alone." };
  }
  if (priceUsd === null || !(priceUsd > 0)) {
    return { status: "dead", statusReason: "No active market found, so it can't be sold." };
  }
  if (valueUsd < MIN_DUST_VALUE_USD) {
    return { status: "dead", statusReason: "Worth less than the fee to trade it." };
  }
  if (liquidityUsd !== null && liquidityUsd !== undefined && liquidityUsd < MIN_LIQUIDITY_USD) {
    return { status: "dead", statusReason: "Almost nobody is trading this token, so it can't be sold reliably." };
  }
  // Liquidity unknown (null) but priced: still sweepable. The quote check before signing catches bad prices.
  if (valueUsd > maxDustUsd) {
    return { status: "core", statusReason: "A larger holding, not dust. Left alone." };
  }
  return { status: "sweepable" };
}

/* ------------------------------------------------------------------ */
/* Wall Street hours                                                   */
/* ------------------------------------------------------------------ */

/** NYSE / NASDAQ full-day closures (dates in New York time). */
const MARKET_HOLIDAYS: Record<string, string> = {
  // 2026
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Presidents' Day",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving",
  "2026-12-25": "Christmas Day",
  // 2027
  "2027-01-01": "New Year's Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Presidents' Day",
  "2027-03-26": "Good Friday",
  "2027-05-31": "Memorial Day",
  "2027-06-18": "Juneteenth (observed)",
  "2027-07-05": "Independence Day (observed)",
  "2027-09-06": "Labor Day",
  "2027-11-25": "Thanksgiving",
  "2027-12-24": "Christmas Day (observed)",
};

/** Days the market closes early, at 1:00 PM New York time. */
const EARLY_CLOSE_DAYS = new Set(["2026-07-02", "2026-11-27", "2026-12-24", "2027-11-26"]);

const OPEN_MINUTES = 9 * 60 + 30;
const CLOSE_MINUTES = 16 * 60;
const EARLY_CLOSE_MINUTES = 13 * 60;

const NEW_YORK_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function newYorkParts(now: Date) {
  const parts: Record<string, string> = {};
  for (const part of NEW_YORK_FORMAT.formatToParts(now)) parts[part.type] = part.value;
  return {
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    minutes: (Number(parts.hour) % 24) * 60 + Number(parts.minute),
  };
}

/**
 * Whether NYSE/NASDAQ regular trading (Mon-Fri 9:30 AM - 4:00 PM New York time) is open
 * right now, including 2026-2027 market holidays and early-close days.
 */
export function getWallStreetStatus(now: Date = new Date()): MarketHoursStatus {
  const { dateKey, weekday, minutes } = newYorkParts(now);
  const isWeekend = weekday === "Sat" || weekday === "Sun";
  const holiday = MARKET_HOLIDAYS[dateKey];
  const closeAt = EARLY_CLOSE_DAYS.has(dateKey) ? EARLY_CLOSE_MINUTES : CLOSE_MINUTES;
  const wallStreetOpen = !isWeekend && !holiday && minutes >= OPEN_MINUTES && minutes < closeAt;

  if (wallStreetOpen) {
    return {
      wallStreetOpen: true,
      label: "Wall Street Open · Solana 24/7",
      sublabel: "Tokenized stocks and gold trade here around the clock",
    };
  }

  let why = "after hours";
  if (holiday) why = `closed today for ${holiday}`;
  else if (isWeekend) why = "closed for the weekend";
  else if (minutes < OPEN_MINUTES) why = "not open yet today";

  return {
    wallStreetOpen: false,
    label: "Wall Street Closed · Trading Live 24/7 on Solana",
    sublabel: `The stock market is ${why}. You can still buy here anytime.`,
  };
}
