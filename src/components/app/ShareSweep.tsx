"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { sweepBlinkUrl } from "../blink";
import { Crossfade } from "./Crossfade";
import { CheckMark } from "./visuals";

/**
 * "Share this sweep": copies a link anyone can open to sweep their own leftover coins into the
 * chosen holding. Same behaviour and wording style as the Share button on the market cards.
 */
export function ShareSweep({
  symbol,
  name,
  className = "",
}: {
  /** Token symbol the link is for, e.g. "NVDAx" */
  symbol: string;
  /** Everyday name used in the sentence, e.g. "NVIDIA", "the S&P 500" */
  name: string;
  className?: string;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [previewHref, setPreviewHref] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setPreviewHref(sweepBlinkUrl(symbol));
    setCopyState("idle");
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, [symbol]);

  async function share() {
    try {
      await navigator.clipboard.writeText(sweepBlinkUrl(symbol));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopyState("idle"), 2500);
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={share}
        aria-label={`Share this sweep: copy a link anyone can use to sweep their own leftover coins into ${name}`}
        className="btn-ghost btn-sm min-h-11 w-full min-w-0"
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
              Share this sweep
            </span>
          )}
        </Crossfade>
        {copyState === "copied" && <span aria-hidden="true" className="ds-underline" />}
      </button>
      <span aria-live="polite" className="sr-only">
        {copyState === "copied" ? `Sweep link for ${name} copied` : ""}
      </span>
      <p className="mt-2 text-[11px] leading-relaxed text-faint">
        {copyState === "failed"
          ? "Couldn't copy the link - open the preview and copy it from there. "
          : `A link anyone can use to sweep their own leftover coins into ${name} in a few taps. `}
        {previewHref && (
          <a
            href={previewHref}
            target="_blank"
            rel="noopener noreferrer"
            className="-my-3 inline-flex items-center gap-0.5 py-3 font-semibold text-mute underline-offset-4 hover:text-lime hover:underline"
          >
            preview
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
            <span className="sr-only"> the sweep link for {name} (opens its page in a new tab)</span>
          </a>
        )}
      </p>
    </div>
  );
}
