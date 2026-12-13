"use client";

import { useEffect } from "react";
import { onceVisible } from "./observe";

/**
 * Mounted once in the root layout. Wires up the page-wide motion plumbing:
 *
 * 1. Scroll reveals: every `[data-reveal]` element gets `data-in` the first time it is
 *    seen. The hidden states live in globals.css behind `html.js-reveal`, a class set
 *    by a tiny inline script in the layout, so without JS everything is simply visible.
 * 2. Spotlight: one delegated pointermove listener that feeds --mx / --my to whichever
 *    `.spotlight` element is under the pointer.
 */
export function MotionRoot() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("js-reveal");
    (window as unknown as { __revealReady?: boolean }).__revealReady = true;

    const seen = new WeakSet<Element>();
    const scan = () => {
      const nodes = document.querySelectorAll("[data-reveal]:not([data-in])");
      nodes.forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        onceVisible(el, () => el.setAttribute("data-in", ""));
      });
    };
    scan();

    // Content that renders later (prices arriving, demo mode) is picked up too.
    let queued = 0;
    const mo = new MutationObserver(() => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        scan();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });

    // Spotlight.
    let frame = 0;
    let lastEvent: PointerEvent | null = null;
    const apply = () => {
      frame = 0;
      const e = lastEvent;
      if (!e || !(e.target instanceof Element)) return;
      const el = e.target.closest<HTMLElement>(".spotlight");
      if (!el) return;
      const rect = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${Math.round(e.clientX - rect.left)}px`);
      el.style.setProperty("--my", `${Math.round(e.clientY - rect.top)}px`);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      lastEvent = e;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    document.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      mo.disconnect();
      if (queued) cancelAnimationFrame(queued);
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener("pointermove", onMove);
      root.classList.remove("js-reveal");
    };
  }, []);

  return null;
}
