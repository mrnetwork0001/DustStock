"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import type { StockMarketItem, StocksResponse } from "@/lib/types";
import { CoinGeckoAttribution } from "./Attribution";
import { MarketStatusPill } from "./MarketStatusPill";
import { TokenLogo } from "./TokenLogo";
import { blinkUrl } from "./blink";
import {
  formatAmount,
  formatCompactUsd,
  formatPct,
  formatTime,
  formatUsd,
  rawToNumber,
} from "./format";
import {
  LAMPORTS_PER_SOL,
  SOL_MINT,
  executeSwap,
  requestSwap,
  solscanTxUrl,
} from "./swap";

interface StockMarketProps {
  stocks: StocksResponse;
  demoMode: boolean;
  lastUpdated: number | null;
  refreshing: boolean;
  /** Reloads /api/stocks and resolves with the new data (null if it failed) */
  onRefresh: () => Promise<StocksResponse | null>;
  /** Told true while a buy is waiting on the wallet or the network */
  onBusyChange?: (busy: boolean) => void;
}

/** A SOL price older than this is refreshed before a buy is sent. */
const SOL_PRICE_MAX_AGE_MS = 90_000;

export function StockMarket({
  stocks,
  demoMode,
  lastUpdated,
  refreshing,
  onRefresh,
  onBusyChange,
}: StockMarketProps) {
  const [openBuy, setOpenBuy] = useState<string | null>(null);
  const [buyBusy, setBuyBusy] = useState(false);

  const stocksRef = useRef(stocks);
  stocksRef.current = stocks;

  const reportBusy = useCallback(
    (busy: boolean) => {
      setBuyBusy(busy);
      onBusyChange?.(busy);
    },
    [onBusyChange]
  );

  /** The live SOL price, refetched first when what we have is more than 90 seconds old. */
  const getFreshSolPrice = useCallback(async (): Promise<number | null> => {
    const current = stocksRef.current;
    const age = current.solPriceFetchedAt
      ? Date.now() - Date.parse(current.solPriceFetchedAt)
      : Number.POSITIVE_INFINITY;
    if (current.solPriceUsd != null && age <= SOL_PRICE_MAX_AGE_MS) {
      return current.solPriceUsd;
    }
    const next = await onRefresh();
    return next?.solPriceUsd ?? null;
  }, [onRefresh]);
  // USDC is the "park it in dollars" option for the sweeper, not something to buy here.
  const assets = stocks.assets.filter((a) => a.category !== "Stablecoin");

  return (
    <section id="market" aria-labelledby="market-title" className="mt-14">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <MarketStatusPill status={stocks.marketStatus} />
          <h2
            id="market-title"
            className="mt-2 text-2xl font-bold tracking-tight text-zinc-950"
          >
            Stocks &amp; gold, open 24/7
          </h2>
          <p className="mt-1 max-w-xl text-sm text-zinc-500">
            {stocks.marketStatus.sublabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <CoinGeckoAttribution />
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {lastUpdated ? `Updated ${formatTime(lastUpdated)}` : "Refresh"}
            <span className="sr-only"> — refresh prices</span>
          </button>
        </div>
      </div>

      {assets.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-600">
          No stocks to show right now.
        </div>
      ) : (
        <div className="mt-5 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {assets.map((asset) => (
            <StockCard
              key={asset.symbol}
              asset={asset}
              solPriceUsd={stocks.solPriceUsd}
              demoMode={demoMode}
              buyOpen={openBuy === asset.symbol}
              buyLocked={buyBusy}
              getFreshSolPrice={getFreshSolPrice}
              onBuyBusyChange={reportBusy}
              onToggleBuy={() => {
                // A panel can't be closed or swapped for another while a buy is in flight.
                if (buyBusy) return;
                setOpenBuy((s) => (s === asset.symbol ? null : asset.symbol));
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ card */

function Sparkline({ points, up }: { points: number[]; up: boolean }) {
  const clean = points.filter((p) => Number.isFinite(p));
  if (clean.length < 2) return null;
  const w = 96;
  const h = 32;
  const pad = 2;
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const coords = clean
    .map((p, i) => {
      const x = pad + (i / (clean.length - 1)) * (w - pad * 2);
      const y = pad + (1 - (p - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      role="img"
      aria-label={`Price trend over the past week: ${up ? "up" : "down"}`}
      className="shrink-0"
    >
      <polyline
        points={coords}
        fill="none"
        stroke={up ? "#059669" : "#e11d48"}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function premiumLine(asset: StockMarketItem): string | null {
  if (asset.premiumPct == null) return null;
  // referencePriceUsd is CoinGecko's reference price for the asset — not a stock-exchange quote.
  const what = `CoinGecko's reference price for ${asset.underlying}`;
  const ref =
    asset.referencePriceUsd != null
      ? ` (${formatUsd(asset.referencePriceUsd)})`
      : "";
  const abs = Math.abs(asset.premiumPct);
  if (abs < 0.05) return `In line with ${what}${ref}`;
  const pct = abs >= 10 ? abs.toFixed(0) : abs.toFixed(abs < 1 ? 2 : 1);
  return `${pct}% ${asset.premiumPct > 0 ? "above" : "below"} ${what}${ref}`;
}

function liquidityLine(
  asset: StockMarketItem
): { text: string; tone: "good" | "ok" | "warn" } | null {
  const liq = asset.liquidityUsd;
  if (liq == null) return null;
  const amount = `${formatCompactUsd(liq)} available`;
  if (liq >= 250_000) return { text: `Easy to trade · ${amount}`, tone: "good" };
  if (liq >= 50_000)
    return { text: `Fine for small orders · ${amount}`, tone: "ok" };
  return {
    text: `Thin market · ${amount} — large orders may get a worse price`,
    tone: "warn",
  };
}

function StockCard({
  asset,
  solPriceUsd,
  demoMode,
  buyOpen,
  buyLocked,
  getFreshSolPrice,
  onBuyBusyChange,
  onToggleBuy,
}: {
  asset: StockMarketItem;
  solPriceUsd: number | null;
  demoMode: boolean;
  buyOpen: boolean;
  /** true while any card's buy is in flight */
  buyLocked: boolean;
  getFreshSolPrice: () => Promise<number | null>;
  onBuyBusyChange: (busy: boolean) => void;
  onToggleBuy: () => void;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [previewHref, setPreviewHref] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelId = useId();

  useEffect(() => {
    setPreviewHref(blinkUrl(asset.symbol));
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, [asset.symbol]);

  async function share() {
    try {
      await navigator.clipboard.writeText(blinkUrl(asset.symbol));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopyState("idle"), 2500);
  }

  const up = (asset.change24h ?? 0) >= 0;
  const premium = premiumLine(asset);
  const liquidity = liquidityLine(asset);
  const spark = asset.sparkline;
  const sparkUp =
    spark && spark.length > 1 ? spark[spark.length - 1] >= spark[0] : up;
  const canBuy = solPriceUsd != null && solPriceUsd > 0;

  return (
    <article className="flex flex-col rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs transition hover:border-zinc-300">
      <div className="flex items-start gap-3">
        <TokenLogo
          src={asset.iconUrl}
          symbol={asset.symbol}
          size={40}
          accentColor={asset.accentColor}
        />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold leading-tight text-zinc-950">
            {asset.name}
          </h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            {asset.symbol}
            <span aria-hidden="true"> · </span>
            <span>{asset.category}</span>
          </p>
        </div>
        <div className="tabular shrink-0 text-right">
          {asset.priceUsd != null ? (
            <div className="text-lg font-bold leading-tight text-zinc-950">
              {formatUsd(asset.priceUsd)}
            </div>
          ) : (
            <div className="text-sm font-medium text-zinc-400">
              Price unavailable
            </div>
          )}
          {asset.change24h != null ? (
            <div
              className={`mt-0.5 inline-flex items-center gap-1 text-xs font-semibold ${
                up ? "text-emerald-600" : "text-rose-600"
              }`}
            >
              {up ? (
                <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {formatPct(asset.change24h)}
              <span className="font-normal text-zinc-400">today</span>
            </div>
          ) : (
            asset.priceUsd != null && (
              <div className="mt-0.5 text-xs text-zinc-400">— today</div>
            )
          )}
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="text-xs leading-relaxed text-zinc-600">
          {asset.description}
        </p>
        {spark && <Sparkline points={spark} up={sparkUp} />}
      </div>

      {(premium || liquidity) && (
        <div className="mt-3 rounded-xl bg-zinc-50 px-3 py-2.5 text-xs leading-relaxed text-zinc-600">
          <div className="font-semibold text-zinc-800">Before you buy</div>
          {premium && <div className="tabular mt-0.5">{premium}</div>}
          {liquidity && (
            <div
              className={`tabular mt-0.5 ${
                liquidity.tone === "warn"
                  ? "text-amber-700"
                  : liquidity.tone === "good"
                    ? "text-emerald-700"
                    : ""
              }`}
            >
              {liquidity.text}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleBuy}
          disabled={!canBuy || buyLocked}
          aria-expanded={buyOpen}
          aria-controls={panelId}
          aria-label={`Buy ${asset.symbol}`}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500"
        >
          {buyOpen ? "Close" : "Buy"}
        </button>
        <button
          type="button"
          onClick={share}
          aria-label={`Share ${asset.symbol}: copy a link anyone can use to buy this in one click`}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-zinc-200 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
        >
          {copyState === "copied" ? (
            <>
              <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              Link copied
            </>
          ) : (
            <>
              <Link2 className="h-4 w-4" aria-hidden="true" />
              Share
            </>
          )}
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {copyState === "copied" ? `Link for ${asset.symbol} copied` : ""}
      </span>

      {!canBuy && (
        <p className="mt-2 text-xs text-amber-700">
          Buying is paused: we can&apos;t get the live price of SOL right now,
          so we can&apos;t work out how much you&apos;d pay.
        </p>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
        {copyState === "failed"
          ? "Couldn't copy the link — open the preview and copy it from there. "
          : "Share: a link anyone can use to buy this in one click. "}
        {previewHref && (
          <a
            href={previewHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 hover:underline"
          >
            preview
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
            <span className="sr-only"> the share link for {asset.symbol} (opens dial.to)</span>
          </a>
        )}
      </p>

      {buyOpen && canBuy && solPriceUsd != null && (
        <div id={panelId}>
          <BuyPanel
            asset={asset}
            solPriceUsd={solPriceUsd}
            demoMode={demoMode}
            getFreshSolPrice={getFreshSolPrice}
            onBusyChange={onBuyBusyChange}
            onClose={onToggleBuy}
          />
        </div>
      )}
    </article>
  );
}

/* ------------------------------------------------------------- buy panel */

const PRESETS = [5, 10, 25];
const MIN_USD = 2;
/** Warn when the tokens received are worth less than this share of the dollars spent. */
const MIN_VALUE_KEPT = 0.97;
/** At send time the fresh quote must be at least this share of the previewed rate. */
const MIN_FRESH_VS_PREVIEW = 0.97;
const MAX_USD = 1000;

type BuyQuote =
  | { status: "idle" }
  | { status: "loading" }
  /** out = token units as traded; lamports = the SOL amount that quote was for */
  | { status: "ok"; out: number; rawOut: string; lamports: number }
  | { status: "noroute" }
  | { status: "error"; message: string };

type BuyStage =
  | { stage: "idle" }
  | { stage: "preparing" }
  | { stage: "approve" }
  | { stage: "confirming"; signature: string }
  | { stage: "done"; signature: string; out: number | null }
  | { stage: "unconfirmed"; signature: string; message: string }
  | { stage: "error"; message: string; signature?: string };

function BuyPanel({
  asset,
  solPriceUsd,
  demoMode,
  getFreshSolPrice,
  onBusyChange,
  onClose,
}: {
  asset: StockMarketItem;
  solPriceUsd: number;
  demoMode: boolean;
  getFreshSolPrice: () => Promise<number | null>;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const { setVisible: openWalletModal } = useWalletModal();

  const [choice, setChoice] = useState<number | "custom">(10);
  const [custom, setCustom] = useState("");
  const [quote, setQuote] = useState<BuyQuote>({ status: "idle" });
  const [buy, setBuy] = useState<BuyStage>({ stage: "idle" });
  const [retry, setRetry] = useState(0);
  const customId = useId();
  /** Guards against a double click sending two buys. */
  const submittingRef = useRef(false);
  const multiplier = asset.uiAmountMultiplier ?? 1;

  const usd = choice === "custom" ? Number(custom) : choice;
  const valid =
    Number.isFinite(usd) && usd >= MIN_USD && usd <= MAX_USD;
  const sol = valid ? usd / solPriceUsd : null;
  const lamports = sol != null ? Math.floor(sol * LAMPORTS_PER_SOL) : null;
  const busy =
    buy.stage === "preparing" ||
    buy.stage === "approve" ||
    buy.stage === "confirming";

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  useEffect(() => {
    if (lamports == null || lamports <= 0) {
      setQuote({ status: "idle" });
      return;
    }
    setQuote({ status: "loading" });
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const res = await requestSwap(
        {
          inputMint: SOL_MINT,
          outputMint: asset.mint,
          amount: String(lamports),
          quoteOnly: true,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      if (res.ok) {
        const out = rawToNumber(res.data.quote.outAmount, asset.decimals);
        setQuote(
          out != null
            ? { status: "ok", out, rawOut: res.data.quote.outAmount, lamports }
            : { status: "error", message: "We couldn't get a preview right now." }
        );
      } else if (res.code === "NO_ROUTE") {
        setQuote({ status: "noroute" });
      } else {
        setQuote({ status: "error", message: res.message });
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [lamports, asset.mint, asset.decimals, retry]);

  async function confirmBuy() {
    if (demoMode) return; // the demo never sends anything
    if (!publicKey || lamports == null || busy || submittingRef.current) return;
    if (quote.status !== "ok" || quote.lamports !== lamports) return;
    submittingRef.current = true;
    const previewRate = Number(quote.rawOut) / quote.lamports;
    try {
      setBuy({ stage: "preparing" });

      // The SOL amount on screen is what gets charged. If the SOL price has moved since it
      // was worked out, stop and let the person see the new amount first.
      const freshSol = await getFreshSolPrice();
      if (freshSol == null || !(freshSol > 0)) {
        setBuy({
          stage: "error",
          message:
            "We couldn't get the live price of SOL just now, so nothing was sent. Please try again.",
        });
        return;
      }
      if (Math.abs(freshSol - solPriceUsd) / solPriceUsd > 0.01) {
        setBuy({
          stage: "error",
          message:
            "The price of SOL just changed, so nothing was sent. Check the new amount and press Buy again.",
        });
        return;
      }

      const built = await requestSwap({
        inputMint: SOL_MINT,
        outputMint: asset.mint,
        amount: String(lamports),
        userPublicKey: publicKey.toBase58(),
      });
      if (!built.ok) {
        setBuy({
          stage: "error",
          message:
            built.code === "NO_ROUTE"
              ? `${asset.symbol} can't be bought right now. Please try again later.`
              : built.code === "PRICE_IMPACT"
                ? `There's too little ${asset.symbol} available to buy this much at a fair price. Try a smaller amount.`
                : built.message,
        });
        return;
      }

      // What is about to be signed must still match the preview.
      const freshRate = Number(built.data.quote.outAmount) / lamports;
      if (!(freshRate >= previewRate * MIN_FRESH_VS_PREVIEW)) {
        setBuy({
          stage: "error",
          message: "The price moved — check the new amount and try again.",
        });
        setRetry((n) => n + 1);
        return;
      }

      setBuy({ stage: "approve" });
      const result = await executeSwap(
        built.data,
        connection,
        sendTransaction,
        (signature) => setBuy({ stage: "confirming", signature })
      );
      if (result.status === "confirmed") {
        const out = rawToNumber(built.data.quote.outAmount, asset.decimals);
        setBuy({
          stage: "done",
          signature: result.signature,
          out: out != null ? out * multiplier : null,
        });
      } else if (result.status === "rejected") {
        setBuy({
          stage: "error",
          message: "You declined the request in your wallet. Nothing was sent.",
        });
      } else if (result.status === "unconfirmed") {
        setBuy({
          stage: "unconfirmed",
          signature: result.signature,
          message: result.message,
        });
      } else {
        setBuy({
          stage: "error",
          message: result.message,
          signature: result.signature,
        });
      }
    } finally {
      submittingRef.current = false;
    }
  }

  const outUsd =
    quote.status === "ok" && asset.priceUsd != null
      ? // priceUsd is per displayed token, so scale to the displayed amount first
        quote.out * multiplier * asset.priceUsd
      : null;
  const poorValue = outUsd != null && valid && outUsd < usd * MIN_VALUE_KEPT;

  const chip = (active: boolean) =>
    `rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
      active
        ? "border-zinc-950 bg-zinc-950 text-white"
        : "border-zinc-200 bg-white text-zinc-800 hover:border-zinc-300"
    }`;

  return (
    <div className="fade-in mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold text-zinc-900">
          How much {asset.symbol}?
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close buy panel"
          className="rounded-full p-1 text-zinc-500 hover:bg-zinc-200"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <fieldset disabled={busy} className="mt-2.5">
        <legend className="sr-only">Amount in US dollars</legend>
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={choice === p}
              onClick={() => setChoice(p)}
              className={chip(choice === p)}
            >
              ${p}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={choice === "custom"}
            onClick={() => setChoice("custom")}
            className={chip(choice === "custom")}
          >
            Other
          </button>
        </div>
        {choice === "custom" && (
          <div className="mt-2.5">
            <label htmlFor={customId} className="text-xs font-medium text-zinc-600">
              Amount in dollars (${MIN_USD}–${MAX_USD.toLocaleString("en-US")})
            </label>
            <div className="mt-1 flex items-center rounded-xl border border-zinc-300 bg-white px-3 focus-within:border-emerald-600">
              <span className="text-sm text-zinc-500" aria-hidden="true">$</span>
              <input
                id={customId}
                type="number"
                inputMode="decimal"
                min={MIN_USD}
                max={MAX_USD}
                step="any"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="15"
                className="w-full bg-transparent px-1.5 py-2 text-sm text-zinc-900 outline-none"
              />
            </div>
          </div>
        )}
      </fieldset>

      <div aria-live="polite" className="tabular mt-3 space-y-1 text-xs text-zinc-600">
        {!valid ? (
          <p>
            {choice === "custom" && custom !== ""
              ? `Enter an amount between $${MIN_USD} and $${MAX_USD.toLocaleString("en-US")}.`
              : "Enter an amount to see what you'd get."}
          </p>
        ) : (
          <>
            <div className="flex justify-between gap-3">
              <span>You pay</span>
              <span className="font-semibold text-zinc-900">
                {formatAmount(sol)} SOL (about {formatUsd(usd)})
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span>You get</span>
              <span className="font-semibold text-zinc-900">
                {quote.status === "ok" ? (
                  `about ${formatAmount(quote.out * multiplier)} ${asset.symbol}${
                    outUsd != null ? ` · ≈ ${formatUsd(outUsd)}` : ""
                  }`
                ) : quote.status === "noroute" ? (
                  "—"
                ) : quote.status === "error" ? (
                  "—"
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-normal text-zinc-500">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Checking…
                  </span>
                )}
              </span>
            </div>
            {quote.status === "noroute" && (
              <p className="text-amber-700">
                {asset.symbol} can&apos;t be bought for this amount right now.
                Try a different amount or come back later.
              </p>
            )}
            {quote.status === "error" && (
              <p className="text-amber-700">
                {quote.message}{" "}
                <button
                  type="button"
                  onClick={() => setRetry((n) => n + 1)}
                  className="font-semibold underline underline-offset-2"
                >
                  Try again
                </button>
              </p>
            )}
            {quote.status === "ok" && outUsd == null && (
              <p className="text-amber-700">
                We can&apos;t show what you&apos;d get in dollars right now
                because {asset.symbol}&apos;s price is unavailable.
              </p>
            )}
            {poorValue && outUsd != null && (
              <p className="font-medium text-amber-700">
                You&apos;d get about {formatUsd(outUsd)} of {asset.symbol} for{" "}
                {formatUsd(usd)} right now. A smaller amount may get a better
                price.
              </p>
            )}
            {quote.status === "ok" && (
              <p className="text-zinc-500">
                The SOL amount is exactly what you&apos;re charged; the dollar
                figures are approximate. There is also a small network fee,
                and the first time you receive {asset.symbol} the network
                charges a small one-time account deposit (about 0.002 SOL).
              </p>
            )}
          </>
        )}
      </div>

      <div className="mt-3">
        {demoMode ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <strong>Demo preview:</strong> this is what you&apos;d get at
            today&apos;s price. No transaction was sent. Connect a wallet to
            buy for real.
          </p>
        ) : !publicKey ? (
          <button
            type="button"
            onClick={() => openWalletModal(true)}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            Connect wallet to buy
          </button>
        ) : buy.stage === "done" ? null : (
          <button
            type="button"
            onClick={() => void confirmBuy()}
            disabled={
              busy ||
              !valid ||
              quote.status !== "ok" ||
              quote.lamports !== lamports
            }
            className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {buy.stage === "preparing" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Getting it ready…
              </>
            ) : buy.stage === "approve" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Approve in your wallet…
              </>
            ) : buy.stage === "confirming" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Finishing up…
              </>
            ) : (
              <>
                Buy {valid ? `about ${formatUsd(usd)}` : ""} of {asset.symbol}
              </>
            )}
          </button>
        )}

        <div aria-live="polite">
          {buy.stage === "done" && (
            <div className="flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Done — you bought
                {buy.out != null
                  ? ` about ${formatAmount(buy.out)} ${asset.symbol}`
                  : ` ${asset.symbol}`}
                .{" "}
                <ReceiptLink signature={buy.signature} />
              </span>
            </div>
          )}
          {buy.stage === "unconfirmed" && (
            <div className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {buy.message} <ReceiptLink signature={buy.signature} />
              </span>
            </div>
          )}
          {buy.stage === "error" && (
            <div className="mt-2 flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {buy.message}{" "}
                {buy.signature && <ReceiptLink signature={buy.signature} />}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ReceiptLink({ signature }: { signature: string }) {
  return (
    <a
      href={solscanTxUrl(signature)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-0.5 font-semibold underline underline-offset-2"
    >
      View receipt
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}
