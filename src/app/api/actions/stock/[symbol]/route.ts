/**
 * Solana Actions / Blinks endpoint: "Buy a tokenized stock with SOL".
 *
 *   GET     -> ActionGetResponse (card metadata + buttons)
 *   POST    -> ActionPostResponse ({ type: "transaction", transaction, message })
 *   OPTIONS -> CORS preflight
 *
 * Follows the Solana Actions spec v2.4 (https://solana.com/docs/advanced/actions).
 *
 * Data integrity: no price is ever hardcoded here. If CoinGecko cannot give a live
 * SOL price, the POST refuses instead of guessing how much SOL to swap. If the stock
 * price is unavailable, the card simply does not show one.
 */
import { NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { fetchSolPrice, fetchTokenizedStocksMarket } from "@/lib/coingecko";
import { clientIp, rateLimit } from "@/lib/http";
import {
  BLINK_MAX_PRICE_IMPACT_FRACTION,
  DEFAULT_SLIPPAGE_BPS,
  buildJupiterSwapTransaction,
  getJupiterQuote,
  getPriceImpactFraction,
  JupiterNoRouteError,
} from "@/lib/jupiter";
import { fetchUiAmountMultipliers, getWallStreetStatus } from "@/lib/solana";
import { findTokenizedAsset, SOL_MINT, TOKENIZED_ASSETS } from "@/lib/tokens";

export const dynamic = "force-dynamic";

const MIN_USD = 1;
const MAX_USD = 1000;
const LAMPORTS_PER_SOL = 1_000_000_000;
const SLIPPAGE_BPS = DEFAULT_SLIPPAGE_BPS; // 150 bps: SOL -> stock is a deep, steady route

/** Same header set as `ACTIONS_CORS_HEADERS` in @solana/actions, plus the spec version headers. */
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
    headers: { ...ACTION_HEADERS, ...extraHeaders },
  });
}

/** Spec-shaped error: `ActionError` is `{ message }` with an HTTP error status. */
function actionError(message: string, status: number) {
  return json({ message }, status);
}

/** Never repeat an arbitrary path segment on a card: only a short, plain ticker is echoed. */
function unknownAssetMessage(symbol: string): string {
  return /^[A-Za-z0-9]{1,10}$/.test(symbol)
    ? `We don't have an asset called "${symbol}" on DustStock.`
    : "We don't have that asset on DustStock.";
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?$/i;

/**
 * Public base URL of this deployment, without a trailing slash.
 * 1. NEXT_PUBLIC_APP_URL when it is set to a real (non-localhost) https/http URL.
 * 2. Otherwise the forwarded host (e.g. a Vercel preview URL).
 * 3. Otherwise the request's own origin.
 */
function getOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if ((url.protocol === "https:" || url.protocol === "http:") && !LOCAL_HOST.test(url.host)) {
        return url.origin;
      }
    } catch {
      // not a URL: fall through
    }
  }

  const forwardedHost = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost && /^[a-z0-9.-]+(:\d+)?$/i.test(forwardedHost)) {
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto =
      forwardedProto === "http" || forwardedProto === "https"
        ? forwardedProto
        : LOCAL_HOST.test(forwardedHost)
          ? "http"
          : "https";
    return `${proto}://${forwardedHost}`;
  }
  return new URL(request.url).origin;
}

function formatUsd(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseAmountUsd(raw: string | null): number | null {
  if (raw === null) return null;
  const cleaned = raw.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < MIN_USD || value > MAX_USD) return null;
  return Math.round(value * 100) / 100;
}

function parseAccount(value: unknown): PublicKey | null {
  if (typeof value !== "string" || value.length < 32 || value.length > 44) return null;
  try {
    return new PublicKey(value);
  } catch {
    return null;
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { symbol } = await context.params;
  const asset = findTokenizedAsset(symbol);
  if (!asset) {
    return actionError(unknownAssetMessage(symbol), 404);
  }

  // Live price from CoinGecko. If it is unavailable we show no price at all.
  let priceUsd: number | null = null;
  try {
    const market = await fetchTokenizedStocksMarket();
    const live = market.assets.find((item) => item.symbol === asset.symbol);
    if (live && typeof live.priceUsd === "number" && Number.isFinite(live.priceUsd)) {
      priceUsd = live.priceUsd;
    }
  } catch {
    priceUsd = null;
  }

  const wallStreet = getWallStreetStatus();
  const origin = getOrigin(request);
  const base = `${origin}/api/actions/stock/${encodeURIComponent(asset.symbol)}`;

  const title =
    priceUsd !== null
      ? `Buy ${asset.name} (${asset.symbol}) · ${formatUsd(priceUsd)}`
      : `Buy ${asset.name} (${asset.symbol})`;

  const description = [
    asset.description,
    wallStreet.wallStreetOpen
      ? "Available on Solana around the clock."
      : "Wall Street is closed right now, but this trades 24/7 on Solana.",
    "Pick an amount and pay with SOL from your wallet.",
    priceUsd !== null ? "Price data by CoinGecko API." : "",
  ]
    .filter(Boolean)
    .join(" ");

  const payload = {
    type: "action",
    icon: `${origin}/icon-512.png`,
    title,
    description,
    label: `Buy ${asset.symbol}`,
    links: {
      actions: [
        ...[5, 10, 25].map((amount) => ({
          type: "transaction",
          label: `Buy $${amount}`,
          href: `${base}?amountUsd=${amount}`,
        })),
        {
          type: "transaction",
          label: "Buy",
          href: `${base}?amountUsd={amountUsd}`,
          parameters: [
            {
              type: "number",
              name: "amountUsd",
              label: `Other amount in dollars ($${MIN_USD}-$${MAX_USD})`,
              required: true,
              min: MIN_USD,
              max: MAX_USD,
            },
          ],
        },
      ],
    },
  };

  return json(payload, 200, { "Cache-Control": "no-store" });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { symbol } = await context.params;
  const asset = findTokenizedAsset(symbol);
  if (!asset) {
    return actionError(unknownAssetMessage(symbol), 404);
  }

  const limit = rateLimit(`blink:${clientIp(request)}`, 30, 60_000);
  if (!limit.allowed) {
    return json(
      { message: "You're going a little fast. Please wait a moment and try again." },
      429,
      { "Retry-After": String(limit.retryAfterSeconds) }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return actionError("We couldn't read your wallet details. Please try again.", 400);
  }

  const account = parseAccount((body as { account?: unknown } | null)?.account);
  if (!account) {
    return actionError("That doesn't look like a valid Solana wallet address.", 400);
  }

  const amountUsd = parseAmountUsd(new URL(request.url).searchParams.get("amountUsd"));
  if (amountUsd === null) {
    return actionError(`Please enter an amount between $${MIN_USD} and $${MAX_USD}.`, 400);
  }

  // Live SOL price from CoinGecko decides how much SOL equals the chosen dollar amount.
  // fetchSolPrice() refetches when its cached value is over a minute old and returns null
  // instead of anything older than 90 seconds. No fresh price -> we refuse rather than guess.
  const sol = await fetchSolPrice();
  if (!sol || !Number.isFinite(sol.priceUsd) || sol.priceUsd <= 0) {
    return actionError(
      "We can't get a fresh SOL price right now, so we won't guess how much to charge you. Nothing was sent. Please try again in a minute.",
      503
    );
  }
  const solPriceUsd = sol.priceUsd;

  const lamports = Math.floor((amountUsd / solPriceUsd) * LAMPORTS_PER_SOL);
  if (!Number.isSafeInteger(lamports) || lamports <= 0) {
    return actionError("That amount is too small to buy. Please try a larger amount.", 400);
  }

  try {
    const quote = await getJupiterQuote({
      inputMint: SOL_MINT,
      outputMint: asset.mint,
      amount: String(lamports),
      slippageBps: SLIPPAGE_BPS,
    });

    // Refuse before building anything if this purchase would move the price noticeably.
    const impact = getPriceImpactFraction(quote);
    if (impact !== null && impact > BLINK_MAX_PRICE_IMPACT_FRACTION) {
      return actionError(
        `${formatUsd(amountUsd)} is too large for the amount of ${asset.symbol} available right now, so you'd get a poor price. Nothing was sent. Try a smaller amount.`,
        422
      );
    }

    const { swapTransaction } = await buildJupiterSwapTransaction({
      quoteResponse: quote,
      userPublicKey: account.toBase58(),
    });
    if (!swapTransaction) {
      return actionError(
        "We couldn't prepare this purchase right now. Nothing was sent. Please try again.",
        502
      );
    }

    // Estimated amount received comes straight from the Jupiter quote (never computed from a guess).
    // xStocks use a Token-2022 "scaled UI amount": wallets show raw / 10^decimals * multiplier,
    // so we apply the on-chain multiplier to match what the buyer will see in their wallet.
    const outRaw = Number((quote as { outAmount?: string | number } | null)?.outAmount);
    let received = "";
    if (Number.isFinite(outRaw) && outRaw > 0) {
      let multiplier: number | null = null;
      try {
        // Same mint list as the market page, so both share one cached RPC read.
        const all = await fetchUiAmountMultipliers(TOKENIZED_ASSETS.map((a) => a.mint));
        multiplier = all[asset.mint] ?? null;
      } catch {
        multiplier = null;
      }
      const base = outRaw / 10 ** asset.decimals;
      received =
        multiplier !== null
          ? ` You should receive about ${(base * multiplier).toLocaleString("en-US", {
              maximumFractionDigits: 6,
            })} ${asset.symbol}.`
          : // Multiplier unreadable: give a deliberately rough figure, no precision claim.
            ` You should receive about ${base.toLocaleString("en-US", {
              maximumSignificantDigits: 2,
            })} ${asset.symbol}.`;
    }

    const solAmount = (lamports / LAMPORTS_PER_SOL).toLocaleString("en-US", {
      maximumFractionDigits: 5,
    });

    return json({
      type: "transaction",
      transaction: swapTransaction,
      message: `Buying ${formatUsd(amountUsd)} of ${asset.symbol} with ${solAmount} SOL.${received} SOL price by CoinGecko API.`,
    });
  } catch (error) {
    if (error instanceof JupiterNoRouteError) {
      return actionError(
        `${asset.symbol} can't be bought for ${formatUsd(amountUsd)} right now because there aren't enough sellers on Solana at the moment. Nothing was sent. Try a different amount or come back later.`,
        422
      );
    }
    console.error("[actions/stock] failed to build swap", error);
    return actionError(
      "We couldn't prepare this purchase right now. Nothing was sent. Please try again in a minute.",
      502
    );
  }
}
