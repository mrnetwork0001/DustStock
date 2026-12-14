"use client";

import { useEffect, useState } from "react";

type TabId = "sweep" | "market" | "faq";

const TABS: { id: TabId; label: string }[] = [
  { id: "sweep", label: "Sweep" },
  { id: "market", label: "Market" },
  { id: "faq", label: "FAQ" },
];

/** Loose specks gathering into one solid block. */
function SweepGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="tab-glyph" aria-hidden="true">
      <circle cx="4.5" cy="6" r="1.4" fill="currentColor" />
      <circle cx="9.5" cy="3.8" r="1.1" fill="currentColor" />
      <circle cx="4" cy="12.5" r="1.1" fill="currentColor" />
      <circle cx="9" cy="9.5" r="1.5" fill="currentColor" />
      <rect x="11" y="11" width="9.5" height="9.5" rx="2.2" fill="currentColor" />
    </svg>
  );
}

/** Three rising bars, the same shape as the logo. */
function MarketGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="tab-glyph" aria-hidden="true">
      <rect x="3.5" y="13" width="4.4" height="7.5" rx="1.3" fill="currentColor" />
      <rect x="9.8" y="8.5" width="4.4" height="12" rx="1.3" fill="currentColor" />
      <rect x="16.1" y="3.5" width="4.4" height="17" rx="1.3" fill="currentColor" />
    </svg>
  );
}

function FaqGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="tab-glyph"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8.2 8.6a3.9 3.9 0 1 1 5.9 3.3c-1.3.8-2.1 1.6-2.1 3.1" />
      <path d="M12 19.2v.1" />
    </svg>
  );
}

const GLYPHS: Record<TabId, () => React.JSX.Element> = {
  sweep: SweepGlyph,
  market: MarketGlyph,
  faq: FaqGlyph,
};

/**
 * Phone navigation: a bar within thumb reach with the three places a visitor goes.
 * Hidden from tablet width up, where the header shows the same links.
 */
export function MobileTabBar() {
  const [active, setActive] = useState<TabId | null>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // The section that has passed the upper part of the screen is the current one.
      const line = window.innerHeight * 0.4;
      let current: TabId | null = null;
      for (const { id } of TABS) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= line && rect.bottom > line) current = id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const index = active ? TABS.findIndex((t) => t.id === active) : -1;

  return (
    <nav aria-label="Sections" className="tabbar md:hidden">
      <span
        aria-hidden="true"
        className="tabbar-marker"
        style={{
          transform: `translateX(${Math.max(index, 0) * 100}%)`,
          opacity: index < 0 ? 0 : 1,
        }}
      >
        <span />
      </span>
      <ul className="grid grid-cols-3">
        {TABS.map(({ id, label }) => {
          const Glyph = GLYPHS[id];
          const on = active === id;
          return (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={on ? "location" : undefined}
                className={`tabbar-item ${on ? "is-on" : ""}`}
              >
                <Glyph />
                <span>{label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
