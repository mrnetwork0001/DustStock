"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { RefreshCw } from "lucide-react";
import { Header } from "@/components/Header";
import { DustSweeper } from "@/components/DustSweeper";
import { StockMarket } from "@/components/StockMarket";
import { Footer } from "@/components/Footer";
import { MobileTabBar } from "@/components/MobileTabBar";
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
    <div id="top" className="has-tabbar relative flex min-h-screen flex-col">
      <Header
        demoMode={demoMode}
        locked={locked}
        onToggleDemo={() => setDemoMode((v) => !v)}
      />

      <main className="page-container flex-1 px-4 sm:px-6">
        <Hero
          stocks={stocks}
          loadError={loadError}
          connected={connected}
          onDemo={startDemo}
          onConnect={connectOrShow}
        />
        <HowItWorks />
        {stocks && !stocks.pricingAvailable && (
          <div role="status" className="notice notice-warn rise-in mt-16">
            <span aria-hidden="true" className="notice-dot bg-warn" />
            <span>
              {stocks.pricingMessage ||
                "Live prices are unavailable right now. We'll keep trying."}
            </span>
          </div>
        )}

        {stocks && loadError && (
          <div role="status" className="notice rise-in mt-6">
            <span aria-hidden="true" className="notice-dot bg-warn" />
            <span>
              Couldn&apos;t refresh prices just now - showing the last update.
            </span>
            <button
              type="button"
              onClick={() => void loadMarket()}
              className="link-rule font-semibold text-bone"
            >
              Try again
            </button>
          </div>
        )}

        <div className="mt-24 sm:mt-32">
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
          <section id="market" className="mt-24 sm:mt-32" aria-live="polite">
            <h2 className="font-display text-4xl leading-[1.05] tracking-[-0.02em] text-bone sm:text-5xl">
              Stocks &amp; gold, <span className="accent-italic">open 24/7</span>
            </h2>
            <div className="panel mt-8 p-8 text-center sm:p-12">
              <p className="font-display text-2xl text-bone">{loadError}</p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-mute">
                Nothing is wrong with your wallet - we just can&apos;t show
                prices at the moment.
              </p>
              <button
                type="button"
                onClick={() => void loadMarket()}
                disabled={refreshing}
                className="btn-ghost btn-sm mt-6"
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
          <section
            id="market"
            className="mt-24 sm:mt-32"
            aria-busy="true"
            aria-label="Loading the market"
          >
            <div className="skeleton h-10 w-72 max-w-full rounded-lg" />
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="panel p-5">
                  <div className="flex items-center gap-3">
                    <div className="skeleton h-10 w-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <div className="skeleton h-4 w-20 rounded" />
                      <div className="skeleton h-3 w-32 rounded" />
                    </div>
                    <div className="skeleton h-5 w-16 rounded" />
                  </div>
                  <div className="skeleton mt-5 h-10 rounded-xl" />
                  <div className="skeleton mt-4 h-9 rounded-full" />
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
      <MobileTabBar />
    </div>
  );
}
