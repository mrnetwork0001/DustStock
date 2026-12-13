import { Check } from "lucide-react";
import type { StocksResponse } from "@/lib/types";
import { CoinGeckoAttribution } from "../Attribution";
import { TokenLogo } from "../TokenLogo";
import { formatPct, formatUsd } from "../format";
import { CtaButtons } from "./CtaButtons";

const TRUST_POINTS = [
  "You approve every trade in your own wallet",
  "Prices from CoinGecko, live",
  "No DustStock fee",
];

interface HeroProps {
  stocks: StocksResponse | null;
  loadError: string | null;
  connected: boolean;
  onDemo: () => void;
  onConnect: () => void;
}

export function Hero({ stocks, loadError, connected, onDemo, onConnect }: HeroProps) {
  const heroAssets = stocks
    ? stocks.assets.filter((a) => a.category !== "Stablecoin")
    : null;

  return (
    <section className="grid items-center gap-8 lg:grid-cols-5 lg:gap-12">
      <div className="fade-up lg:col-span-3">
        {stocks && (
          <p
            className={`mb-4 inline-flex items-center gap-2 text-sm font-semibold ${
              stocks.marketStatus.wallStreetOpen
                ? "text-emerald-700"
                : "text-amber-700"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                stocks.marketStatus.wallStreetOpen
                  ? "bg-emerald-500"
                  : "bg-amber-500"
              }`}
            />
            {stocks.marketStatus.wallStreetOpen
              ? "Wall Street is open. These trade around the clock."
              : "Wall Street is closed. These trade anyway."}
          </p>
        )}
        <h1 className="text-4xl font-extrabold leading-[1.08] tracking-tight text-zinc-950 sm:text-5xl">
          Turn forgotten coins in your wallet into{" "}
          <span className="text-emerald-600">
            Apple, NVIDIA, the S&amp;P 500 or gold.
          </span>
        </h1>
        <p className="mt-4 max-w-xl text-base leading-relaxed text-zinc-600">
          Wallets fill up with tiny leftover coins that are too small to
          bother selling one by one. DustStock gathers them up, shows what
          they&apos;re worth today, and turns them into one holding you
          actually recognise.
        </p>
        <CtaButtons
          className="mt-6"
          connected={connected}
          onDemo={onDemo}
          onConnect={onConnect}
        />
        <ul className="mt-5 flex flex-col gap-x-5 gap-y-1.5 text-xs font-medium text-zinc-600 sm:flex-row sm:flex-wrap">
          {TRUST_POINTS.map((point) => (
            <li key={point} className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              {point}
            </li>
          ))}
        </ul>
      </div>

      <aside
        aria-label="Live prices"
        className="fade-up fade-up-late rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-2"
      >
        <div className="flex items-center justify-between gap-3 px-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
            What you can own
          </span>
          <CoinGeckoAttribution />
        </div>
        <ul className="mt-2 divide-y divide-zinc-100">
          {heroAssets
            ? heroAssets.map((a) => (
                <li key={a.symbol}>
                  <a
                    href="#market"
                    className="flex items-center gap-3 rounded-xl px-1 py-2.5 hover:bg-zinc-50"
                  >
                    <TokenLogo
                      src={a.iconUrl}
                      symbol={a.symbol}
                      size={32}
                      accentColor={a.accentColor}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-zinc-900">
                        {a.name}
                      </span>
                      <span className="block text-xs text-zinc-500">
                        {a.symbol}
                      </span>
                    </span>
                    <span className="tabular shrink-0 text-right">
                      <span className="block text-sm font-semibold text-zinc-900">
                        {formatUsd(a.priceUsd)}
                      </span>
                      <span
                        className={`block text-xs font-medium ${
                          a.change24h == null
                            ? "text-zinc-400"
                            : a.change24h >= 0
                              ? "text-emerald-600"
                              : "text-rose-600"
                        }`}
                      >
                        {formatPct(a.change24h)}
                      </span>
                    </span>
                  </a>
                </li>
              ))
            : loadError
              ? (
                <li className="px-1 py-6 text-center text-sm text-zinc-500">
                  Live prices are unavailable right now.
                </li>
              )
              : Array.from({ length: 6 }).map((_, i) => (
                <li key={i} className="flex items-center gap-3 px-1 py-2.5" aria-hidden="true">
                  <span className="h-8 w-8 animate-pulse rounded-full bg-zinc-200" />
                  <span className="flex-1 space-y-1.5">
                    <span className="block h-3.5 w-28 animate-pulse rounded bg-zinc-200" />
                    <span className="block h-3 w-12 animate-pulse rounded bg-zinc-100" />
                  </span>
                  <span className="h-4 w-14 animate-pulse rounded bg-zinc-200" />
                </li>
              ))}
        </ul>
      </aside>
    </section>
  );
}
