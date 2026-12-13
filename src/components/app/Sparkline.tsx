"use client";

import { useEffect, useRef, useState } from "react";

/** Seven-day price line. Draws itself in the first time it scrolls into view. */
export function Sparkline({ points, up }: { points: number[]; up: boolean }) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);

  const clean = points.filter((p) => Number.isFinite(p));
  if (clean.length < 2) return null;
  const w = 96;
  const h = 32;
  const pad = 3;
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const xy = clean.map((p, i) => {
    const x = pad + (i / (clean.length - 1)) * (w - pad * 2);
    const y = pad + (1 - (p - min) / span) * (h - pad * 2);
    return [x, y] as const;
  });
  const coords = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [lastX, lastY] = xy[xy.length - 1];
  const area = `${pad},${h} ${coords} ${lastX.toFixed(1)},${h}`;

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      role="img"
      aria-label={`Price trend over the past week: ${up ? "up" : "down"}`}
      data-in={seen}
      className={`ds-spark shrink-0 overflow-visible ${up ? "text-up" : "text-down"}`}
    >
      <g className="ds-spark-line">
        <polygon points={area} fill="currentColor" opacity="0.1" />
        <polyline
          points={coords}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <circle className="ds-spark-dot" cx={lastX} cy={lastY} r="2.4" fill="currentColor" />
    </svg>
  );
}
