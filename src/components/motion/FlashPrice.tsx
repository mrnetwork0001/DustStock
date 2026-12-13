"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Shows a formatted price and briefly flashes it green or red when a refresh changes
 * the underlying number. Give it a `key` per asset so switching assets never flashes.
 */
export function FlashPrice({
  value,
  children,
  className = "",
}: {
  /** The raw number the text was formatted from (null = unavailable). */
  value: number | null | undefined;
  /** The already formatted text. */
  children: React.ReactNode;
  className?: string;
}) {
  const previous = useRef(value);
  const [flash, setFlash] = useState<{ dir: "up" | "down"; n: number } | null>(null);

  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (before == null || value == null || before === value) return;
    setFlash((f) => ({ dir: value > before ? "up" : "down", n: (f?.n ?? 0) + 1 }));
    const timer = setTimeout(() => setFlash(null), 1200);
    return () => clearTimeout(timer);
  }, [value]);

  return (
    <span
      // A new key restarts the one-shot animation when two changes land back to back.
      key={flash ? flash.n : "still"}
      className={`${flash ? (flash.dir === "up" ? "flash-up" : "flash-down") : ""} ${className}`}
    >
      {children}
    </span>
  );
}
