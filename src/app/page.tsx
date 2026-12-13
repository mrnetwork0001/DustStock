"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { AlertCircle, Info, RefreshCw } from "lucide-react";
import { Header } from "@/components/Header";
import { DustSweeper } from "@/components/DustSweeper";
import { StockMarket } from "@/components/StockMarket";
import { Footer } from "@/components/Footer";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { AlwaysOpen } from "@/components/landing/AlwaysOpen";
import { BlinkSection } from "@/components/landing/BlinkSection";
import { SafetyCards } from "@/components/landing/SafetyCards";
import { Faq } from "@/components/landing/Faq";
import { FinalCta } from "@/components/landing/FinalCta";
import type { ApiError, StocksResponse } from "@/lib/types";

// Kept slow on purpose: the CoinGecko quota is small. The market section has a manual refresh.
const REFRESH_MS = 5 * 60_000;
// Returning to the tab refreshes prices, but not more than once a minute.
const VISIBLE_REFRESH_MIN_AGE_MS = 60_000;

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

export default function HomePage() {
  const [stocks, setStocks] = useState<StocksResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [demoMode, setDemoModeRaw] = useState(false);
  // While a real trade is waiting on the wallet or the network, demo mode and the wallet stay as they are.
  const [sweepBusy, setSweepBusy] = useState(false);
  const [buyBusy, setBuyBusy] = useState(false);
  const locked = sweepBusy || buyBusy;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const lastUpdatedRef = useRef<number | null>(null);

  const setDemoMode = useCallback((next: boolean | ((v: boolean) => boolean)) => {
    if (lockedRef.current) return;
    setDemoModeRaw(next);
  }, []);
  const requestId = useRef(0);
  const { connected } = useWallet();
  const { setVisible: openWalletModal } = useWalletModal();

  function startDemo() {
    if (lockedRef.current) return;
    setDemoMode(true);
    // Wait a frame so the sweeper has rendered its demo state before scrolling to it.
    requestAnimationFrame(() => scrollToId("sweep"));
  }

  function connectOrShow() {
    if (connected) scrollToId("sweep");
    else if (!lockedRef.current) openWalletModal(true);
  }

  const loadMarket = useCallback(async (): Promise<StocksResponse | null> => {
    const id = ++requestId.current;
    setRefreshing(true);
    try {
      const res = await fetch("/api/stocks", { cache: "no-store" });
      const data = (await res.json()) as StocksResponse | ApiError;
      if (!res.ok || !("assets" in data) || !Array.isArray(data.assets)) {
        throw new Error(
          ("error" in data && data.error) ||
            "We couldn't load the market right now."
        );
      }
      if (id !== requestId.current) return data;
      setStocks(data);
      setLoadError(null);
      setLastUpdated(Date.now());
      lastUpdatedRef.current = Date.now();
      return data;
    } catch (err) {
      if (id !== requestId.current) return null;
      setLoadError(
        err instanceof Error && err.message && !/fetch|json|token/i.test(err.message)
          ? err.message
          : "We couldn't load the market right now."
      );
      return null;
    } finally {
      if (id === requestId.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadMarket();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void loadMarket();
    }, REFRESH_MS);
    // Coming back to the tab: prices (and the SOL price used for buying) may be old.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const last = lastUpdatedRef.current;
      if (last == null || Date.now() - last > VISIBLE_REFRESH_MIN_AGE_MS) {
        void loadMarket();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadMarket]);

  return (
    <div id="top" className="flex min-h-screen flex-col">
      <Header
        marketStatus={stocks?.marketStatus ?? null}
        demoMode={demoMode}
        locked={locked}
        onToggleDemo={() => setDemoMode((v) => !v)}
      />

      <main className="page-container flex-1 px-4 pt-8 sm:px-6 sm:pt-12">
        <Hero
          stocks={stocks}
          loadError={loadError}
          connected={connected}
          onDemo={startDemo}
          onConnect={connectOrShow}
        />
        <HowItWorks />
        {stocks && !stocks.pricingAvailable && (
          <div
            role="status"
            className="mt-6 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {stocks.pricingMessage ||
                "Live prices are unavailable right now. We'll keep trying."}
            </span>
          </div>
        )}

        {stocks && loadError && (
          <div
            role="status"
            className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-sm text-zinc-600"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>
              Couldn&apos;t refresh prices just now — showing the last update.
            </span>
            <button
              type="button"
              onClick={() => void loadMarket()}
              className="font-semibold text-emerald-700 hover:underline"
            >
              Try again
            </button>
          </div>
        )}

        <div className="mt-8">
          <DustSweeper
            demoMode={demoMode}
            stocks={stocks}
            stocksError={stocks ? null : loadError}
            onEnableDemo={() => setDemoMode(true)}
            onExitDemo={() => setDemoMode(false)}
            onBusyChange={setSweepBusy}
          />
        </div>

        {stocks ? (
          <StockMarket
            stocks={stocks}
            demoMode={demoMode}
            lastUpdated={lastUpdated}
            refreshing={refreshing}
            onRefresh={loadMarket}
            onBusyChange={setBuyBusy}
          />
        ) : loadError ? (
          <section id="market" className="mt-14" aria-live="polite">
            <h2 className="text-2xl font-bold tracking-tight text-zinc-950">
              Stocks &amp; gold, open 24/7
            </h2>
            <div className="mt-5 rounded-2xl border border-zinc-200 bg-white p-8 text-center">
              <AlertCircle className="mx-auto h-6 w-6 text-amber-600" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium text-zinc-800">{loadError}</p>
              <p className="mt-1 text-xs text-zinc-500">
                Nothing is wrong with your wallet — we just can&apos;t show
                prices at the moment.
              </p>
              <button
                type="button"
                onClick={() => void loadMarket()}
                disabled={refreshing}
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                Try again
              </button>
            </div>
          </section>
        ) : (
          <section id="market" className="mt-14" aria-busy="true" aria-label="Loading the market">
            <div className="h-7 w-64 animate-pulse rounded-lg bg-zinc-200" />
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-zinc-200 bg-white p-5"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 animate-pulse rounded-full bg-zinc-200" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-20 animate-pulse rounded bg-zinc-200" />
                      <div className="h-3 w-32 animate-pulse rounded bg-zinc-100" />
                    </div>
                    <div className="h-5 w-16 animate-pulse rounded bg-zinc-200" />
                  </div>
                  <div className="mt-5 h-10 animate-pulse rounded-xl bg-zinc-100" />
                  <div className="mt-4 h-9 animate-pulse rounded-full bg-zinc-100" />
                </div>
              ))}
            </div>
          </section>
        )}
        <AlwaysOpen />
        <BlinkSection stocks={stocks} />
        <SafetyCards />
        <Faq />
        <FinalCta
          connected={connected}
          onDemo={startDemo}
          onConnect={connectOrShow}
        />
      </main>

      <Footer />
    </div>
  );
}
