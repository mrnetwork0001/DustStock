"use client";

import { useEffect, useState } from "react";

interface TokenLogoProps {
  src: string | null | undefined;
  symbol: string;
  size?: number;
  accentColor?: string;
  className?: string;
}

/** Token/asset logo with a letter-avatar fallback when the image is missing or fails to load. */
export function TokenLogo({
  src,
  symbol,
  size = 36,
  accentColor,
  className = "",
}: TokenLogoProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const style = { width: size, height: size };

  if (!src || failed) {
    const letter = (symbol.trim().charAt(0) || "?").toUpperCase();
    return (
      <span
        aria-hidden="true"
        style={{
          ...style,
          fontSize: Math.max(11, Math.round(size * 0.42)),
          backgroundColor: accentColor || undefined,
        }}
        className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold ${
          accentColor ? "text-white" : "bg-zinc-200 text-zinc-600"
        } ${className}`}
      >
        {letter}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={style}
      className={`shrink-0 rounded-full bg-zinc-100 object-cover ring-1 ring-zinc-200/70 ${className}`}
    />
  );
}
