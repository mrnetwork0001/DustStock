"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { StocksResponse } from "@/lib/types";
import { blinkUrl } from "../blink";
import { formatUsd } from "../format";
import { Reveal } from "../motion/Reveal";
import { LogoMark, Wordmark } from "./LogoMark";
import { SectionHeading } from "./SectionHeading";

const SYMBOL = "NVDAx";

export function BlinkSection({ stocks }: { stocks: StocksResponse | null }) {
  const [href, setHref] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setHref(blinkUrl(SYMBOL));
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const asset = stocks?.assets.find((a) => a.symbol === SYMBOL) ?? null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(blinkUrl(SYMBOL));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopyState("idle"), 2500);
  }

  return (
    <section
      aria-labelledby="blink-title"
      className="mt-24 grid items-center gap-x-16 gap-y-12 sm:mt-32 lg:grid-cols-12"
    >
      <div className="lg:col-span-7">
        <SectionHeading
          id="blink-title"
          eyebrow="Blinks"
          title="Share a stock like a link"
          italic="like a link"
        >
          Every stock here has a link called a Blink: whoever opens it can buy
          a few dollars&apos; worth in one click, from their own wallet.
        </SectionHeading>
        <Reveal className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
          {href && (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary"
            >
              Try a live one
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only"> (opens the NVIDIA page in a new tab)</span>
            </a>
          )}
          <button type="button" onClick={copy} className="btn-ghost">
            {copyState === "copied" ? "Link copied" : `Copy the ${SYMBOL} link`}
          </button>
        </Reveal>
        <p aria-live="polite" className="mt-3 min-h-4 text-xs text-warn">
          {copyState === "failed"
            ? "Couldn't copy the link. Open the live one and copy it from there."
            : ""}
        </p>
      </div>

      {/* Static illustration of what the link looks like when opened. */}
      <Reveal className="lg:col-span-5">
        <div
          role="img"
          aria-label={`Illustration of a Blink: a card titled Buy NVIDIA xStock (${SYMBOL}) with buttons for 5, 10 and 25 dollars`}
          className="blink-card panel spotlight logo-hover mx-auto w-full max-w-sm p-4"
        >
          <div className="blink-art flex aspect-[2/1] items-center justify-center gap-3 rounded-2xl border border-line bg-ink">
            <LogoMark size={40} />
            <Wordmark className="text-3xl" />
          </div>
          <div className="label-mono mt-4 text-[10px] text-faint">Preview, not clickable</div>
          <div className="mt-1 font-display text-xl text-bone">
            Buy NVIDIA xStock ({SYMBOL})
          </div>
          <div className="mt-1 text-xs text-mute">
            {asset?.priceUsd != null ? (
              <>
                Live price <span className="num text-bone">{formatUsd(asset.priceUsd)}</span>
                {" · "}Powered by CoinGecko API
              </>
            ) : (
              "Shows the live price when opened"
            )}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {["$5", "$10", "$25"].map((amount) => (
              <span
                key={amount}
                className="num rounded-full border border-line bg-panel-2 py-2 text-center text-sm text-bone"
              >
                {amount}
              </span>
            ))}
          </div>
        </div>
      </Reveal>
    </section>
  );
}
