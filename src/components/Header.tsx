"use client";

import { WalletNotice } from "./app/WalletNotice";
import dynamic from "next/dynamic";
import { LogoMark, Wordmark } from "./landing/LogoMark";
import { ScrollProgress } from "./motion/ScrollProgress";

const WalletMultiButton = dynamic(
  async () =>
    (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  {
    ssr: false,
    loading: () => (
      <span
        aria-hidden="true"
        className="skeleton inline-block h-10 w-32 rounded-full"
      />
    ),
  }
);

interface HeaderProps {
  demoMode: boolean;
  /** true while a real trade is in flight: demo and wallet switching are paused */
  locked?: boolean;
  onToggleDemo: () => void;
}

const NAV = [
  ["#sweep", "Sweep"],
  ["#market", "Market"],
  ["#faq", "FAQ"],
];

export function Header({
  demoMode,
  locked = false,
  onToggleDemo,
}: HeaderProps) {
  return (
    <header className="site-header sticky top-0 z-30">
      <div className="page-container-wide flex items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-6 md:grid md:grid-cols-[1fr_auto_1fr]">
        <a
          href="#top"
          className="logo-hover flex items-center gap-2.5 justify-self-start rounded-xl"
          aria-label="DustStock home"
        >
          <LogoMark size={26} />
          <Wordmark className="hidden min-[430px]:block" />
        </a>

        <nav aria-label="Sections" className="hidden items-center gap-8 md:flex">
          {NAV.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="link-grow text-sm font-semibold text-mute transition-colors hover:text-bone"
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 justify-self-end">
          <button
            type="button"
            onClick={onToggleDemo}
            disabled={locked}
            aria-pressed={demoMode}
            title={locked ? "Available again once the current trade has finished" : undefined}
            className={`btn-ghost btn-sm h-10 ${demoMode ? "demo-on" : ""}`}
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
      <WalletNotice />
      <ScrollProgress />
    </header>
  );
}
