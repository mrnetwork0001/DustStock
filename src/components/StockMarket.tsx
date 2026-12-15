"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Copy, ExternalLink, RefreshCw, X } from "lucide-react";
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
import { Crossfade } from "./app/Crossfade";
import { Sparkline } from "./app/Sparkline";
import {
  CheckMark,
  Spinner,
  StatusGlyph,
  trackSpotlight,
  usePriceFlash,
} from "./app/visuals";
import "./app/app-motion.css";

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
    <section id="market" aria-labelledby="market-title" className="mt-16 sm:mt-20">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <span className="label-mono">The market</span>
          <h2
            id="market-title"
            className="mt-3 font-display text-3xl leading-[1.08] tracking-tight text-bone sm:text-4xl"
          >
            Stocks &amp; gold, <em className="italic text-lime">open 24/7</em>
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-mute">
            {stocks.marketStatus.sublabel}
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <MarketStatusPill status={stocks.marketStatus} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <CoinGeckoAttribution />
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={refreshing}
              className="btn-ghost btn-sm min-h-10"
            >
              <RefreshCw
                className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {lastUpdated ? `Updated ${formatTime(lastUpdated)}` : "Refresh"}
              <span className="sr-only"> - refresh prices</span>
            </button>
          </div>
        </div>
      </div>

      {assets.length === 0 ? (
        <div className="panel mt-6 p-8 text-center text-sm text-mute">
          No stocks to show right now.
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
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

function premiumLine(asset: StockMarketItem): string | null {
  if (asset.premiumPct == null) return null;
  // referencePriceUsd is CoinGecko's reference price for the asset - not a stock-exchange quote.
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
    text: `Thin market · ${amount} - large orders may get a worse price`,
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

  // Visual only: flashes the price when a refresh brings a different real price.
  const priceFlash = usePriceFlash(asset.priceUsd);

  return (
    <article
      onPointerMove={trackSpotlight}
      className="panel spotlight rise-in flex min-w-0 flex-col p-5"
    >
      <div className="flex items-start gap-3">
        <TokenLogo
          src={asset.iconUrl}
          symbol={asset.symbol}
          size={44}
          accentColor={asset.accentColor}
        />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-xl leading-tight text-bone">
            {asset.name}
          </h3>
          <p className="mt-1 font-mono text-[11px] tracking-[0.08em] text-mute">
            {asset.symbol}
            <span aria-hidden="true"> · </span>
            <span>{asset.category}</span>
          </p>
        </div>
        <div className="num shrink-0 text-right">
          {asset.priceUsd != null ? (
            <div
              key={priceFlash.key}
              className={`text-lg leading-tight text-bone ${priceFlash.className}`}
            >
              {formatUsd(asset.priceUsd)}
            </div>
          ) : (
            <div className="font-sans text-sm font-medium text-faint">
              Price unavailable
            </div>
          )}
          {asset.change24h != null ? (
            <div
              className={`mt-1 inline-flex items-center gap-1.5 text-xs ${
                up ? "text-up" : "text-down"
              }`}
            >
              {formatPct(asset.change24h)}
              <span className="font-sans text-faint">today</span>
            </div>
          ) : (
            asset.priceUsd != null && (
              <div className="mt-1 text-xs text-faint">- today</div>
            )
          )}
        </div>
      </div>

      <div className="mt-4 flex items-end justify-between gap-4">
        <p className="text-xs leading-relaxed text-mute">
          {asset.description}
        </p>
        {spark && <Sparkline points={spark} up={sparkUp} />}
      </div>

      {(premium || liquidity) && (
        <div className="mt-4 border-t border-line pt-3 text-xs leading-relaxed text-mute">
          <div className="label-mono">Before you buy</div>
          {premium && <div className="tabular mt-1.5">{premium}</div>}
          {liquidity && (
            <div
              className={`tabular mt-1 flex items-start gap-2 ${
                liquidity.tone === "warn" ? "text-warn" : ""
              }`}
            >
              <span
                aria-hidden="true"
                className={`mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full ${
                  liquidity.tone === "warn"
                    ? "bg-warn"
                    : liquidity.tone === "good"
                      ? "bg-lime"
                      : "bg-faint"
                }`}
              />
              <span>{liquidity.text}</span>
            </div>
          )}
        </div>
      )}

      <div className="mt-5 flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleBuy}
          disabled={!canBuy || buyLocked}
          aria-expanded={buyOpen}
          aria-controls={panelId}
          aria-label={`Buy ${asset.symbol}`}
          className={`${buyOpen ? "btn-ghost" : "btn-primary"} btn-sm min-h-11 min-w-0 flex-1`}
        >
          {buyOpen ? "Close" : "Buy"}
        </button>
        <button
          type="button"
          onClick={share}
          aria-label={`Share ${asset.symbol}: copy a link anyone can use to buy this in one click`}
          className="btn-ghost btn-sm min-h-11 min-w-0 flex-1"
        >
          <Crossfade as="span" id={copyState === "copied" ? "copied" : "share"}>
            {copyState === "copied" ? (
              <span className="inline-flex items-center gap-1.5">
                <CheckMark className="h-4 w-4 text-lime" />
                Link copied
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <Copy className="h-4 w-4" aria-hidden="true" />
                Share
              </span>
            )}
          </Crossfade>
          {copyState === "copied" && <span aria-hidden="true" className="ds-underline" />}
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {copyState === "copied" ? `Link for ${asset.symbol} copied` : ""}
      </span>

      {!canBuy && (
        <p className="mt-3 text-xs leading-relaxed text-warn">
          Buying is paused: we can&apos;t get the live price of SOL right now,
          so we can&apos;t work out how much you&apos;d pay.
        </p>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-faint">
        {copyState === "failed"
          ? "Couldn't copy the link - open the preview and copy it from there. "
          : "Share: a link anyone can use to buy this in one click. "}
        {previewHref && (
          <a
            href={previewHref}
            target="_blank"
            rel="noopener noreferrer"
            className="-my-3 inline-flex items-center gap-0.5 py-3 font-semibold text-mute underline-offset-4 hover:text-lime hover:underline"
          >
            preview
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
            <span className="sr-only"> the share link for {asset.symbol} (opens its page in a new tab)</span>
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
          message: "The price moved - check the new amount and try again.",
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

  const chip = (active: boolean, numeric = true) =>
    `ds-press ${numeric ? "num" : "font-semibold"} inline-flex min-h-10 items-center rounded-full border px-4 text-sm disabled:cursor-not-allowed disabled:opacity-60 ${
      active
        ? "border-lime bg-lime/10 text-lime"
        : "border-line bg-panel text-bone hover:border-faint"
    }`;

  // Visual only: which message block is showing, for the cross-fade.
  const outcomeView =
    buy.stage === "done" || buy.stage === "unconfirmed" || buy.stage === "error"
      ? buy.stage
      : "none";

  return (
    <div className="ds-open mt-5 rounded-[var(--radius-tile)] border border-line bg-ink p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="font-display text-lg leading-tight text-bone">
          How much {asset.symbol}?
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close buy panel"
          className="-mr-2 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-mute transition-colors hover:bg-panel-2 hover:text-bone disabled:cursor-not-allowed disabled:opacity-40"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <fieldset disabled={busy} className="mt-3 min-w-0">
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
            className={chip(choice === "custom", false)}
          >
            Other
          </button>
        </div>
        {choice === "custom" && (
          <div className="ds-fade-in mt-3">
            <label htmlFor={customId} className="text-xs font-medium text-mute">
              Amount in dollars (${MIN_USD}–${MAX_USD.toLocaleString("en-US")})
            </label>
            <div className="mt-1.5 flex items-center rounded-[var(--radius-tile)] border border-line bg-panel px-3.5 transition-colors focus-within:border-lime focus-within:ring-2 focus-within:ring-lime/25">
              <span className="num text-sm text-mute" aria-hidden="true">$</span>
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
                className="num h-11 w-full bg-transparent px-2 text-base text-bone placeholder:text-faint focus-visible:outline-none!"
              />
            </div>
          </div>
        )}
      </fieldset>

      <div aria-live="polite" className="tabular mt-4 text-xs leading-relaxed text-mute">
        {!valid ? (
          <p>
            {choice === "custom" && custom !== ""
              ? `Enter an amount between $${MIN_USD} and $${MAX_USD.toLocaleString("en-US")}.`
              : "Enter an amount to see what you'd get."}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line py-2.5">
              <span className="label-mono shrink-0">You pay</span>
              <span className="num ml-auto text-right text-sm text-bone">
                {formatAmount(sol)} SOL (about {formatUsd(usd)})
              </span>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-y border-line py-2.5">
              <span className="label-mono shrink-0">You get</span>
              <span
                key={quote.status}
                className={`ds-fade-in num ml-auto text-right text-sm ${
                  quote.status === "ok" ? "text-lime" : "text-bone"
                }`}
              >
                {quote.status === "ok" ? (
                  `about ${formatAmount(quote.out * multiplier)} ${asset.symbol}${
                    outUsd != null ? ` · ≈ ${formatUsd(outUsd)}` : ""
                  }`
                ) : quote.status === "noroute" ? (
                  "-"
                ) : quote.status === "error" ? (
                  "-"
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-sans text-mute">
                    <Spinner className="h-3 w-3" />
                    Checking…
                  </span>
                )}
              </span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {quote.status === "noroute" && (
                <p className="text-warn">
                  {asset.symbol} can&apos;t be bought for this amount right now.
                  Try a different amount or come back later.
                </p>
              )}
              {quote.status === "error" && (
                <p className="text-warn">
                  {quote.message}{" "}
                  <button
                    type="button"
                    onClick={() => setRetry((n) => n + 1)}
                    className="-my-3 py-3 font-semibold underline underline-offset-2"
                  >
                    Try again
                  </button>
                </p>
              )}
              {quote.status === "ok" && outUsd == null && (
                <p className="text-warn">
                  We can&apos;t show what you&apos;d get in dollars right now
                  because {asset.symbol}&apos;s price is unavailable.
                </p>
              )}
              {poorValue && outUsd != null && (
                <p className="font-medium text-warn">
                  You&apos;d get about {formatUsd(outUsd)} of {asset.symbol} for{" "}
                  {formatUsd(usd)} right now. A smaller amount may get a better
                  price.
                </p>
              )}
              {quote.status === "ok" && (
                <p className="text-faint">
                  The SOL amount is exactly what you&apos;re charged; the dollar
                  figures are approximate. There is also a small network fee,
                  and the first time you receive {asset.symbol} the network
                  charges a small one-time account deposit (about 0.002 SOL).
                </p>
              )}
            </div>
          </>
        )}
      </div>

      <div className="mt-4">
        {demoMode ? (
          <p className="rounded-[var(--radius-tile)] border border-dust/45 bg-dust/5 px-3.5 py-3 text-xs leading-relaxed text-bone">
            <strong className="text-dust">Demo preview:</strong> this is what you&apos;d get at
            today&apos;s price. No transaction was sent. Connect a wallet to
            buy for real.
          </p>
        ) : !publicKey ? (
          <button
            type="button"
            onClick={() => openWalletModal(true)}
            className={BUY_CTA_CLASS}
          >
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
            className={BUY_CTA_CLASS}
          >
            <Crossfade as="span" id={busy ? buy.stage : "label"}>
              {buy.stage === "preparing" ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" />
                  Getting it ready…
                </span>
              ) : buy.stage === "approve" ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" />
                  Approve in your wallet…
                </span>
              ) : buy.stage === "confirming" ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" />
                  Finishing up…
                </span>
              ) : (
                <span>
                  Buy {valid ? `about ${formatUsd(usd)}` : ""} of {asset.symbol}
                </span>
              )}
            </Crossfade>
          </button>
        )}

        <div aria-live="polite">
          <Crossfade id={outcomeView}>
            {buy.stage === "done" && (
              <div className="ds-land ds-ring flex items-start gap-2.5 rounded-[var(--radius-tile)] border border-lime/50 bg-lime/10 px-3.5 py-3 text-xs leading-relaxed text-bone">
                <StatusGlyph kind="done" className="mt-0.5 h-4 w-4 text-lime" />
                <span>
                  Done - you bought
                  {buy.out != null
                    ? ` about ${formatAmount(buy.out)} ${asset.symbol}`
                    : ` ${asset.symbol}`}
                  .{" "}
                  <ReceiptLink signature={buy.signature} />
                </span>
              </div>
            )}
            {buy.stage === "unconfirmed" && (
              <div className="mt-2.5 flex items-start gap-2.5 rounded-[var(--radius-tile)] border border-warn/40 bg-warn/10 px-3.5 py-3 text-xs leading-relaxed text-bone">
                <StatusGlyph kind="alert" className="mt-0.5 h-4 w-4 text-warn" />
                <span>
                  {buy.message} <ReceiptLink signature={buy.signature} />
                </span>
              </div>
            )}
            {buy.stage === "error" && (
              <div className="mt-2.5 flex items-start gap-2.5 rounded-[var(--radius-tile)] border border-down/40 bg-down/10 px-3.5 py-3 text-xs leading-relaxed text-bone">
                <StatusGlyph kind="alert" className="mt-0.5 h-4 w-4 text-down" />
                <span>
                  {buy.message}{" "}
                  {buy.signature && <ReceiptLink signature={buy.signature} />}
                </span>
              </div>
            )}
          </Crossfade>
        </div>
      </div>
    </div>
  );
}

/** The filled button of the buy panel. Wraps on narrow cards instead of overflowing. */
const BUY_CTA_CLASS =
  "btn-primary h-auto! min-h-12 w-full whitespace-normal! px-5! py-3! text-center leading-snug!";

function ReceiptLink({ signature }: { signature: string }) {
  return (
    <a
      href={solscanTxUrl(signature)}
      target="_blank"
      rel="noopener noreferrer"
      className="-my-3 inline-flex items-center gap-0.5 py-3 font-semibold text-lime underline underline-offset-4"
    >
      View receipt
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}
