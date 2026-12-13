"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";

/** Remembers the last real value shown, so a count-up can resume after the number was off screen. */
export interface NumberMemory {
  key: string;
  value: number;
}

/**
 * Display-only count between two real values. It never invents a start value: the first time
 * a number appears it is shown as is, and it only animates from the previous real value to the
 * new one. The settled text is always exactly `format(value)`; screen readers only get that.
 */
export function AnimatedNumber({
  value,
  format,
  memory,
  memoryKey = "",
  duration = 650,
  className,
}: {
  value: number;
  format: (n: number) => string;
  /** Optional ref owned by the parent; lets the count-up survive this element unmounting */
  memory?: MutableRefObject<NumberMemory | null>;
  memoryKey?: string;
  duration?: number;
  className?: string;
}) {
  const [shown, setShown] = useState<number>(() => {
    const m = memory?.current;
    return m && m.key === memoryKey && Number.isFinite(m.value) ? m.value : value;
  });
  const shownRef = useRef(shown);
  const keyRef = useRef(memoryKey);

  useEffect(() => {
    const set = (n: number) => {
      shownRef.current = n;
      setShown(n);
    };
    const sameSeries = keyRef.current === memoryKey;
    keyRef.current = memoryKey;
    if (memory) memory.current = { key: memoryKey, value };

    const from = shownRef.current;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      !sameSeries ||
      reduce ||
      from === value ||
      !Number.isFinite(from) ||
      !Number.isFinite(value)
    ) {
      set(value);
      return;
    }

    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      if (t >= 1) {
        set(value);
        return;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      set(from + (value - from) * eased);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // format/duration/memory are stable enough for a visual effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, memoryKey]);

  return (
    <>
      <span aria-hidden="true" className={className}>
        {format(shown)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
