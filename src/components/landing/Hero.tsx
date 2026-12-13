import type { StocksResponse } from "@/lib/types";
import { CoinGeckoAttribution } from "../Attribution";
import { TokenLogo } from "../TokenLogo";
import { formatPct, formatUsd } from "../format";
import { FlashPrice } from "../motion/FlashPrice";
import { Label, Reveal, Words } from "../motion/Reveal";
import { CtaButtons } from "./CtaButtons";
import { Settle } from "./Settle";

const TRUST_POINTS = [
  "You approve every trade",
  "Live prices from CoinGecko",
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
  const open = stocks?.marketStatus.wallStreetOpen;

  return (
    <section className="pt-6 sm:pt-10 lg:pt-14">
      <div className="grid items-center gap-x-10 gap-y-14 lg:grid-cols-12">
        <div className="lg:col-span-7">
          {stocks ? (
            <Label key="status" immediate dot={open ? "lime" : "warn"} className="max-w-md">
              {open
                ? "Wall Street is open. These trade around the clock."
                : "Wall Street is closed. These trade anyway."}
            </Label>
          ) : (
            <Label key="default" immediate dot="dust" className="max-w-md">
              Stocks and gold, open 24/7
            </Label>
          )}

          <h1 className="hero-title mt-6 text-balance font-display text-[2.7rem] font-normal leading-[1.02] tracking-[-0.025em] text-bone sm:text-6xl xl:text-7xl">
            <Words immediate text="Turn" />
            <Words
              immediate
              startIndex={1}
              text="forgotten coins"
              italic="forgotten coins"
              italicClassName="accent-italic text-dust"
            />
            <Words immediate startIndex={3} text="in your wallet into" />
            <Words
              immediate
              startIndex={7}
              text="Apple, NVIDIA, the S&P 500 or gold."
              italic="Apple, NVIDIA, the S&P 500 or gold."
              italicClassName="accent-italic text-lime"
            />
          </h1>

          <p className="hero-late mt-6 max-w-lg text-base leading-relaxed text-mute sm:text-lg">
            DustStock gathers the tiny leftover coins in your wallet, shows
            what they&apos;re worth today, and turns them into one holding you
            actually recognise.
          </p>

          <CtaButtons
            className="hero-late hero-late-2 mt-8"
            connected={connected}
            onDemo={onDemo}
            onConnect={onConnect}
          />

          <ul className="hero-late hero-late-3 mt-8 flex flex-col gap-y-2 sm:flex-row sm:flex-wrap sm:items-center">
            {TRUST_POINTS.map((point) => (
              <li
                key={point}
                className="label-mono border-line sm:border-l sm:px-4 sm:first:border-l-0 sm:first:pl-0"
              >
                {point}
              </li>
            ))}
          </ul>
        </div>

        <div className="hero-late lg:col-span-5">
          <Settle assets={heroAssets} unavailable={!stocks && !!loadError} />
        </div>
      </div>

      {/* What you can own: every asset with its live price. */}
      <div className="mt-16 sm:mt-24">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <Label className="min-w-0 flex-1" as="h2">
            What you can own
          </Label>
          <CoinGeckoAttribution />
        </div>
        <ul className="own-strip mt-2">
          {heroAssets ? (
            heroAssets.map((a, i) => (
              <Reveal as="li" key={a.symbol} index={i} className="own-cell">
                <a href="#market" className="spotlight own-link">
                  <span className="flex items-center gap-2.5">
                    <TokenLogo
                      src={a.iconUrl}
                      symbol={a.symbol}
                      size={28}
                      accentColor={a.accentColor}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-bone">
                        {a.name}
                      </span>
                    </span>
                  </span>
                  <span className="mt-4 flex items-baseline justify-between gap-2">
                    <FlashPrice value={a.priceUsd} className="num text-lg text-bone">
                      {formatUsd(a.priceUsd)}
                    </FlashPrice>
                    <span
                      className={`num text-xs ${
                        a.change24h == null
                          ? "text-faint"
                          : a.change24h >= 0
                            ? "text-up"
                            : "text-down"
                      }`}
                    >
                      {formatPct(a.change24h)}
                    </span>
                  </span>
                </a>
              </Reveal>
            ))
          ) : loadError ? (
            <li className="col-span-full py-8 text-sm text-mute">
              Live prices are unavailable right now.
            </li>
          ) : (
            Array.from({ length: 5 }).map((_, i) => (
              <li key={i} className="own-cell" aria-hidden="true">
                <span className="own-link">
                  <span className="flex items-center gap-2.5">
                    <span className="skeleton h-7 w-7 rounded-full" />
                    <span className="skeleton h-3.5 w-24 rounded" />
                  </span>
                  <span className="skeleton mt-4 block h-5 w-20 rounded" />
                </span>
              </li>
            ))
          )}
        </ul>
      </div>
    </section>
  );
}
