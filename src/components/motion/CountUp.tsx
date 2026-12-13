"use client";

import { useEffect, useRef, useState } from "react";
import { onceVisible, prefersReducedMotion } from "./observe";

const DURATION_MS = 1100;

function format(value: number, decimals: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Counts up to `value` the first time it scrolls into view (ease-out, about a second).
 * The server render and the no-JS page show the final value, and so does reduced motion.
 * Only ever pass a real number: this animates the way a figure arrives, never the figure.
 */
export function CountUp({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  className = "",
  mono = true,
}: {
  /** false keeps the surrounding typeface (for large display numerals) */
  mono?: boolean;
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  const done = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // After the first run, a changed value is shown at once.
    if (done.current || prefersReducedMotion()) {
      setShown(value);
      return;
    }
    let frame = 0;
    const cancel = onceVisible(el, () => {
      done.current = true;
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / DURATION_MS);
        const eased = 1 - Math.pow(1 - t, 3);
        setShown(value * eased);
        if (t < 1) frame = requestAnimationFrame(tick);
        else setShown(value);
      };
      setShown(0);
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancel();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [value]);

  const final = `${prefix}${format(value, decimals)}${suffix}`;
  return (
    <span ref={ref} className={`${mono ? "num" : "tabular"} ${className}`} aria-label={final}>
      <span aria-hidden="true">
        {prefix}
        {format(shown, decimals)}
        {suffix}
      </span>
    </span>
  );
}
