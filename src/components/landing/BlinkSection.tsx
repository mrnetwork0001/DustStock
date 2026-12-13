"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, Link2 } from "lucide-react";
import type { StocksResponse } from "@/lib/types";
import { blinkUrl } from "../blink";
import { formatUsd } from "../format";
import { SectionHeading } from "./SectionHeading";

const SYMBOL = "NVDAx";

export function BlinkSection({ stocks }: { stocks: StocksResponse | null }) {
  const [href, setHref] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [iconFailed, setIconFailed] = useState(false);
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
    <section aria-labelledby="blink-title" className="mt-16">
      <div className="grid items-center gap-8 rounded-3xl border border-zinc-200 bg-white p-5 sm:p-8 lg:grid-cols-2">
        <div>
          <SectionHeading
            id="blink-title"
            eyebrow="Blinks"
            title="Share a stock like a link"
          >
            Every stock here has a link called a Blink: whoever opens it
            can buy a few dollars&apos; worth in one click, from their own
            wallet.
          </SectionHeading>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800"
              >
                Try a live one
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only"> (opens dial.to)</span>
              </a>
            )}
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-zinc-300 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 hover:bg-zinc-100"
            >
              {copyState === "copied" ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  Link copied
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  Copy the {SYMBOL} link
                </>
              )}
            </button>
          </div>
          <p aria-live="polite" className="mt-2 min-h-4 text-xs text-amber-700">
            {copyState === "failed"
              ? "Couldn't copy the link — open the live one and copy it from there."
              : ""}
          </p>
        </div>

        {/* Static illustration of what the link looks like when opened. */}
        <div
          role="img"
          aria-label={`Illustration of a Blink: a card titled Buy NVIDIA xStock (${SYMBOL}) with buttons for 5, 10 and 25 dollars`}
          className="mx-auto w-full max-w-sm rounded-2xl border border-zinc-200 bg-zinc-50 p-4 shadow-sm"
        >
          <div className="flex aspect-[2/1] items-center justify-center rounded-xl bg-zinc-950">
            {iconFailed ? (
              <span className="text-lg font-bold text-white">DustStock</span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src="/icon-512.png"
                alt=""
                width={96}
                height={96}
                onError={() => setIconFailed(true)}
                className="h-24 w-24 rounded-2xl"
              />
            )}
          </div>
          <div className="mt-3 text-[11px] text-zinc-400">Preview — not clickable</div>
          <div className="mt-0.5 text-base font-bold text-zinc-950">
            Buy NVIDIA xStock ({SYMBOL})
          </div>
          <div className="tabular mt-0.5 text-xs text-zinc-500">
            {asset?.priceUsd != null
              ? `Live price ${formatUsd(asset.priceUsd)} · Powered by CoinGecko API`
              : "Shows the live price when opened"}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {["$5", "$10", "$25"].map((amount) => (
              <span
                key={amount}
                className="rounded-lg bg-zinc-950 py-2 text-center text-sm font-semibold text-white"
              >
                {amount}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
