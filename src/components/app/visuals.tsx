"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";

/** Feeds the pointer position to the shared `.spotlight` glow. */
export function trackSpotlight(e: PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${e.clientX - r.left}px`);
  el.style.setProperty("--my", `${e.clientY - r.top}px`);
}

/**
 * Visual only: says which way a real price moved since the previous render that had one.
 * Returns a class (`flash-up` / `flash-down` / "") and a key that changes on every move,
 * so the one-shot CSS flash restarts. Nothing is fetched and no number is produced.
 */
export function usePriceFlash(value: number | null): { className: string; key: number } {
  const prev = useRef(value);
  const [flash, setFlash] = useState<{ dir: "up" | "down"; n: number } | null>(null);

  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before == null || value == null || before === value) return;
    setFlash((f) => ({ dir: value > before ? "up" : "down", n: (f?.n ?? 0) + 1 }));
  }, [value]);

  return flash
    ? { className: flash.dir === "up" ? "flash-up" : "flash-down", key: flash.n }
    : { className: "", key: 0 };
}

/* ------------------------------------------------------------- glyphs */

export function Spinner({
  className = "h-4 w-4",
  label,
}: {
  className?: string;
  label?: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className={`shrink-0 animate-spin ${className}`}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.5" />
      <path d="M14.25 8A6.25 6.25 0 0 0 8 1.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export type StatusGlyphKind = "done" | "failed" | "skipped" | "alert" | "idle" | "info";

/** Small status marks. Functional, not decorative: each one says how a step ended. */
export function StatusGlyph({
  kind,
  className = "h-4 w-4",
  label,
}: {
  kind: StatusGlyphKind;
  className?: string;
  label?: string;
}) {
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  const common = {
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: `shrink-0 ${className}`,
    ...a11y,
  };
  switch (kind) {
    case "done":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.25" fill="currentColor" stroke="none" />
          <path d="M5 8.3l2 2 4-4.4" stroke="var(--color-ink)" />
        </svg>
      );
    case "failed":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M5.9 5.9l4.2 4.2M10.1 5.9l-4.2 4.2" />
        </svg>
      );
    case "skipped":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M5.2 8h5.6" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 4.8v3.7M8 11.1v.1" />
        </svg>
      );
    case "info":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 7.4v3.8M8 4.9v.1" />
        </svg>
      );
    default:
      return (
        <svg {...common} strokeDasharray="2 2.6">
          <circle cx="8" cy="8" r="6.25" />
        </svg>
      );
  }
}

export function CheckMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d="M3.5 8.4l3 3 6-6.6" />
    </svg>
  );
}

/* ---------------------------------------------------------- sand field */

// Fixed positions (percent of the panel) so server and client render the same dots.
const MOTES: readonly [number, number, number][] = [
  [6, 18, 4], [13, 62, 3], [19, 34, 6], [24, 82, 3], [31, 12, 3], [36, 54, 5],
  [44, 22, 3], [52, 9, 4], [58, 40, 3], [63, 84, 5], [69, 16, 3], [74, 58, 6],
  [80, 30, 3], [86, 76, 4], [91, 14, 3], [95, 48, 5], [9, 88, 4], [47, 90, 3],
  [3, 44, 3], [28, 66, 4], [66, 68, 3], [88, 52, 3], [40, 80, 4], [55, 62, 3],
];

/**
 * Drifting sand dots behind the connect panel. On hover or focus of the panel
 * (`.ds-connect`) they gather toward the point given by `toX` / `toY` (percent).
 */
export function SandField({ toX = 50, toY = 74 }: { toX?: number; toY?: number }) {
  return (
    <div aria-hidden="true" className="ds-sand pointer-events-none absolute inset-0 overflow-hidden">
      {MOTES.map(([x, y, size], i) => (
        <span
          key={i}
          className="ds-sand-mote"
          style={
            {
              left: `${x}%`,
              top: `${y}%`,
              opacity: 0.3 + (i % 4) * 0.15,
              "--gx": `calc(${(toX - x).toFixed(1)} * 1cqw + ${((i % 5) - 2) * 9}px)`,
              "--gy": `calc(${(toY - y).toFixed(1)} * 1cqh + ${((i % 3) - 1) * 7}px)`,
              "--d": `${(i % 6) * 45}ms`,
              "--t": `${7 + (i % 5) * 1.3}s`,
              "--a": `${-(i % 7) * 0.9}s`,
            } as CSSProperties
          }
        >
          <i style={{ width: size, height: size }} />
        </span>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------- sweep lane */

/**
 * The coin being converted, gliding along a lane toward the target. Position follows the
 * step's real status only: getting ready (start), waiting for approval (half way),
 * finishing (at the target). Purely decorative, so it is hidden from assistive tech.
 */
export function SweepLane({
  stage,
  coin,
  target,
}: {
  stage: "preparing" | "approve" | "confirming";
  coin: ReactNode;
  target: ReactNode;
}) {
  return (
    <div aria-hidden="true" data-stage={stage} className="ds-lane mt-4 flex items-center gap-3">
      <div className="relative h-10 min-w-0 flex-1">
        <span className="absolute inset-x-4 top-1/2 border-t border-dashed border-line" />
        <div className="ds-lane-carrier absolute inset-0 flex items-center">
          <span className="relative flex h-8 w-8 items-center justify-center">
            <span className="ds-lane-mote absolute right-full top-1/2 mr-3 h-1 w-1 rounded-full bg-dust" />
            <span
              className="ds-lane-mote absolute right-full top-1/3 mr-1 h-[3px] w-[3px] rounded-full bg-dust"
              style={{ animationDelay: "-0.6s" }}
            />
            <span className="ds-lane-chip flex h-8 w-8 items-center justify-center rounded-full bg-panel-2 ring-1 ring-dust/60">
              {coin}
            </span>
          </span>
        </div>
      </div>
      <span className="ds-lane-target flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-tile)] bg-panel-2 ring-2 ring-lime/70">
        {target}
      </span>
    </div>
  );
}
