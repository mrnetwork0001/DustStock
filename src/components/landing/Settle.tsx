"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { StockMarketItem } from "@/lib/types";
import { TokenLogo } from "../TokenLogo";
import { formatPct, formatUsd } from "../format";

/**
 * "The settle": the hero's always-moving object. A tilted glass tray in which a few
 * unlabeled sand coin chips drift in, sweep along an arc and merge into one stock tile.
 *
 * The loop itself is pure CSS (globals.css, "The settle"). This component only swaps
 * the asset on every loop, pauses the loop (hover, focus, off-screen) and tilts the
 * tray a few degrees toward the pointer.
 *
 * Hard rule: the only numbers shown are the asset's live price and 24h change from
 * /api/stocks. The chips carry no amounts, and a missing price is a dash.
 */

// angle (deg), start radius (cqw, relative to the tray width), size (px), delay (s), opacity
const CHIPS: [number, number, number, number, number][] = [
  [-168, 41, 22, 0.0, 1],
  [-128, 45, 13, 0.14, 0.75],
  [-84, 37, 18, 0.32, 0.95],
  [-38, 46, 11, 0.22, 0.65],
  [8, 43, 20, 0.06, 0.9],
  [52, 39, 13, 0.38, 0.7],
  [104, 42, 24, 0.18, 1],
  [146, 36, 12, 0.42, 0.8],
];

const MAX_TILT_DEG = 6;

export function Settle({
  assets,
  unavailable = false,
}: {
  /** null while the first load is in flight */
  assets: StockMarketItem[] | null;
  /** true when prices could not be loaded at all */
  unavailable?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [onScreen, setOnScreen] = useState(true);

  const count = assets?.length ?? 0;
  const asset = assets && count > 0 ? assets[index % count] : null;

  // Off-screen: stop the loop.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      ([entry]) => setOnScreen(entry.isIntersecting),
      { threshold: 0.05 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Pointer tilt, written straight to CSS variables so React does not re-render.
  useEffect(() => {
    const el = rootRef.current;
    const tilt = tiltRef.current;
    if (!el || !tilt) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let rx = 0;
    let ry = 0;
    const apply = () => {
      frame = 0;
      tilt.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
      tilt.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width - 0.5;
      const py = (e.clientY - rect.top) / rect.height - 0.5;
      ry = Math.max(-1, Math.min(1, px * 2)) * MAX_TILT_DEG;
      rx = Math.max(-1, Math.min(1, py * 2)) * -MAX_TILT_DEG;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      rx = 0;
      ry = 0;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    el.addEventListener("pointermove", onMove, { passive: true });
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const paused = hovered || focused || !onScreen;
  const change = asset?.change24h ?? null;

  return (
    <div
      ref={rootRef}
      className="settle"
      data-paused={paused ? "true" : "false"}
      onPointerEnter={(e) => {
        if (e.pointerType !== "touch") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <div aria-hidden="true" className="settle-shadow" />
      <div className="settle-float">
        <div ref={tiltRef} className="settle-tilt">
          <div
            className="settle-tray"
            role="img"
            aria-label={
              asset
                ? `Animation: leftover coins gather into one holding. Showing ${asset.name}, live price ${formatUsd(asset.priceUsd)}.`
                : "Animation: leftover coins gather into one holding."
            }
          >
            <div className="settle-glass">
              <span className="settle-sweep" />
            </div>

            <span className="settle-tag label-mono">
              <span className="h-1.5 w-1.5 rounded-full bg-dust" />
              Leftover coins
            </span>

            <div className="settle-stage">
              <span className="settle-slot" />
              <span className="settle-ring" />
              <div
                className="settle-tile"
                onAnimationIteration={(e) => {
                  // The tile is invisible at the loop point: swap the asset there.
                  if (e.target === e.currentTarget && count > 1) {
                    setIndex((i) => (i + 1) % count);
                  }
                }}
              >
                {asset ? (
                  <>
                    <div className="flex items-center gap-3">
                      <TokenLogo
                        src={asset.iconUrl}
                        symbol={asset.symbol}
                        size={44}
                        accentColor={asset.accentColor}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-bold leading-tight text-bone">
                          {asset.name}
                        </div>
                        <div className="label-mono mt-1">{asset.symbol}</div>
                      </div>
                    </div>
                    <div className="mt-4 flex items-end justify-between gap-3 border-t border-line pt-3">
                      <div>
                        <div className="label-mono">Live price</div>
                        <div className="num mt-1 text-[1.6rem] leading-none text-bone">
                          {formatUsd(asset.priceUsd)}
                        </div>
                      </div>
                      <div
                        className={`num pb-0.5 text-sm ${
                          change == null ? "text-faint" : change >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {formatPct(change)}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-3">
                      <span className="skeleton h-11 w-11 shrink-0 rounded-full" />
                      <div className="flex-1">
                        <span className="skeleton block h-[15px] w-32 rounded" />
                        <span className="skeleton mt-2 block h-[11px] w-14 rounded" />
                      </div>
                    </div>
                    <div className="mt-4 flex items-end justify-between gap-3 border-t border-line pt-3">
                      <div>
                        <div className="label-mono">Live price</div>
                        {unavailable ? (
                          <div className="num mt-1 text-[1.6rem] leading-none text-mute">-</div>
                        ) : (
                          <span className="skeleton mt-1 block h-[1.6rem] w-28 rounded" />
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="settle-orbits">
              {CHIPS.map(([angle, radius, size, delay, opacity], i) => (
                <span
                  key={i}
                  className="settle-orbit"
                  style={
                    {
                      "--a": `${angle}deg`,
                      "--r": `${radius}cqw`,
                      "--d": `${delay}s`,
                    } as CSSProperties
                  }
                >
                  <span className="settle-chip-path">
                    <span
                      className="settle-chip"
                      style={{ width: size, height: size, opacity }}
                    />
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
