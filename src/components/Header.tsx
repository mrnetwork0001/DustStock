"use client";

import dynamic from "next/dynamic";
import { Sparkles } from "lucide-react";
import type { MarketHoursStatus } from "@/lib/types";
import { MarketStatusPill } from "./MarketStatusPill";

const WalletMultiButton = dynamic(
  async () =>
    (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  {
    ssr: false,
    loading: () => (
      <span
        aria-hidden="true"
        className="inline-block h-10 w-32 animate-pulse rounded-full bg-zinc-200"
      />
    ),
  }
);

interface HeaderProps {
  marketStatus: MarketHoursStatus | null;
  demoMode: boolean;
  /** true while a real trade is in flight: demo and wallet switching are paused */
  locked?: boolean;
  onToggleDemo: () => void;
}

export function Header({
  marketStatus,
  demoMode,
  locked = false,
  onToggleDemo,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/85 backdrop-blur-md">
      <div className="page-container flex items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6">
        <a
          href="#top"
          className="flex items-center gap-2.5 rounded-xl"
          aria-label="DustStock home"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-950 text-white shadow-sm">
            <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          </span>
          <span className="hidden min-[430px]:block">
            <span className="block text-base font-bold leading-tight tracking-tight text-zinc-950">
              DustStock
            </span>
            <span className="hidden text-xs text-zinc-500 lg:block">
              Leftover coins into stocks &amp; gold
            </span>
          </span>
        </a>

        <nav aria-label="Sections" className="hidden items-center gap-1 md:flex">
          {[
            ["#sweep", "Sweep"],
            ["#market", "Market"],
            ["#faq", "FAQ"],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-full px-3 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
            >
              {label}
            </a>
          ))}
        </nav>

        {marketStatus && (
          <MarketStatusPill
            status={marketStatus}
            className="hidden xl:inline-flex"
          />
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleDemo}
            disabled={locked}
            aria-pressed={demoMode}
            title={locked ? "Available again once the current trade has finished" : undefined}
            className={`whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 rounded-full px-3.5 py-2.5 text-xs font-semibold transition ${
              demoMode
                ? "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
                : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100"
            }`}
          >
            {demoMode ? "Exit demo" : "Try the demo"}
          </button>
          {/* No switching or disconnecting wallets in the middle of a trade. */}
          <div
            inert={locked}
            aria-disabled={locked}
            title={locked ? "Available again once the current trade has finished" : undefined}
            className={locked ? "pointer-events-none opacity-50" : undefined}
          >
            <WalletMultiButton />
          </div>
        </div>
      </div>
    </header>
  );
}
