"use client";

import { useEffect, useRef } from "react";

/**
 * The page's backdrop: sand-coloured motes drifting like dust in a light beam.
 * Motes near the pointer are gently drawn toward it and brighten, and every few
 * seconds a loose cluster condenses into a small solid lime square, the product's
 * idea in miniature. Purely decorative: fixed, behind everything, no pointer events.
 */

const FRAME_MS = 1000 / 40; // ~40fps is plenty for slow drift
const DUST: [number, number, number] = [232, 217, 168]; // --color-dust
const LIME: [number, number, number] = [200, 247, 81]; // --color-lime
const POINTER_RADIUS = 170;
const CLUSTER_RADIUS = 130;
const CLUSTER_MAX = 16;

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  /** 0..1 fade used when a mote is (re)born */
  life: number;
  /** index into clusters, or -1 */
  cluster: number;
}

interface Cluster {
  x: number;
  y: number;
  /** ms since it started */
  t: number;
  size: number;
  alive: boolean;
}

// Cluster timeline, in ms.
const GATHER_MS = 1500;
const HOLD_MS = 1700;
const FADE_MS = 1100;

export function DustField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let dpr = 1;
    let motes: Mote[] = [];
    const clusters: Cluster[] = [];
    const pointer = { x: 0, y: 0, active: false, seenAt: 0 };
    let raf = 0;
    let last = 0;
    let acc = 0;
    let time = 0;
    let nextCluster = 2600;

    const spawn = (m: Mote, anywhere: boolean) => {
      m.x = Math.random() * width;
      m.y = Math.random() * height;
      const speed = 0.04 + Math.random() * 0.1;
      const dir = Math.random() * Math.PI * 2;
      m.vx = Math.cos(dir) * speed + 0.03; // a faint overall drift to the right
      m.vy = Math.sin(dir) * speed - 0.015; // and slightly upward, like warm air
      // Mostly fine specks with a few larger, softer ones.
      const big = Math.random() < 0.12;
      m.r = big ? 1.6 + Math.random() * 1.2 : 0.5 + Math.random() * 0.9;
      m.alpha = big ? 0.1 + Math.random() * 0.14 : 0.16 + Math.random() * 0.34;
      m.phase = Math.random() * Math.PI * 2;
      m.life = anywhere ? 1 : 0;
      m.cluster = -1;
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(110, Math.min(340, Math.round((width * height) / 5200)));
      if (motes.length > count) motes.length = count;
      while (motes.length < count) {
        const m = {} as Mote;
        spawn(m, true);
        motes.push(m);
      }
      for (const m of motes) {
        if (m.x > width || m.y > height) spawn(m, true);
      }
    };

    const startCluster = () => {
      // Somewhere in the middle 80% of the screen, away from the pointer.
      const cx = width * (0.1 + Math.random() * 0.8);
      const cy = height * (0.12 + Math.random() * 0.76);
      const near: { m: Mote; d: number }[] = [];
      for (const m of motes) {
        if (m.cluster !== -1) continue;
        const d = Math.hypot(m.x - cx, m.y - cy);
        if (d < CLUSTER_RADIUS) near.push({ m, d });
      }
      if (near.length < 5) return;
      near.sort((a, b) => a.d - b.d);
      let slot = clusters.findIndex((c) => !c.alive);
      if (slot === -1) slot = clusters.push({ x: 0, y: 0, t: 0, size: 0, alive: false }) - 1;
      const c = clusters[slot];
      c.x = cx;
      c.y = cy;
      c.t = 0;
      c.size = 7 + Math.random() * 4;
      c.alive = true;
      for (const { m } of near.slice(0, CLUSTER_MAX)) m.cluster = slot;
    };

    const step = (dt: number) => {
      time += dt;
      const f = dt / FRAME_MS; // 1 at the target frame rate

      nextCluster -= dt;
      if (nextCluster <= 0) {
        startCluster();
        nextCluster = 4200 + Math.random() * 2600;
      }
      for (const c of clusters) {
        if (!c.alive) continue;
        c.t += dt;
        if (c.t > GATHER_MS + HOLD_MS + FADE_MS) c.alive = false;
      }
      if (pointer.active && time - pointer.seenAt > 2500) pointer.active = false;

      for (const m of motes) {
        if (m.life < 1) m.life = Math.min(1, m.life + 0.012 * f);

        if (m.cluster !== -1) {
          const c = clusters[m.cluster];
          if (!c.alive || c.t > GATHER_MS + HOLD_MS) {
            // The square has formed and is fading: this mote is reborn elsewhere.
            spawn(m, false);
            continue;
          }
          // Ease toward the centre, faster as the gather completes.
          const pull = 0.012 + 0.07 * Math.min(1, c.t / GATHER_MS) ** 2;
          m.x += (c.x - m.x) * pull * f;
          m.y += (c.y - m.y) * pull * f;
          continue;
        }

        // Slow drift with a soft sideways sway.
        const sway = Math.sin(time * 0.00045 + m.phase) * 0.05;
        let ax = 0;
        let ay = 0;
        if (pointer.active) {
          const dx = pointer.x - m.x;
          const dy = pointer.y - m.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < POINTER_RADIUS * POINTER_RADIUS && d2 > 64) {
            const d = Math.sqrt(d2);
            const strength = (1 - d / POINTER_RADIUS) * 0.022;
            ax = (dx / d) * strength;
            ay = (dy / d) * strength;
          }
        }
        m.vx += ax * f;
        m.vy += ay * f;
        // Settle back toward the lazy base speed so nothing ever races.
        const speed = Math.hypot(m.vx, m.vy);
        if (speed > 0.16) {
          const k = 1 - 0.035 * f;
          m.vx *= k;
          m.vy *= k;
        }
        m.x += (m.vx + sway) * f;
        m.y += m.vy * f;

        if (m.x < -6) m.x = width + 6;
        else if (m.x > width + 6) m.x = -6;
        if (m.y < -6) m.y = height + 6;
        else if (m.y > height + 6) m.y = -6;
      }
    };

    const square = (x: number, y: number, s: number) => {
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") ctx.roundRect(x - s / 2, y - s / 2, s, s, s * 0.22);
      else ctx.rect(x - s / 2, y - s / 2, s, s);
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);

      for (const m of motes) {
        let a = m.alpha * m.life;
        let r = m.r;
        if (m.cluster !== -1) {
          const c = clusters[m.cluster];
          const g = Math.min(1, c.t / GATHER_MS);
          a = Math.min(0.9, a + 0.35 * g);
          // Once gathered, the motes are the square: stop drawing them.
          if (c.t > GATHER_MS) continue;
        } else {
          a *= 0.78 + 0.22 * Math.sin(time * 0.0011 + m.phase * 3);
          if (pointer.active) {
            const d = Math.hypot(pointer.x - m.x, pointer.y - m.y);
            if (d < POINTER_RADIUS) {
              const near = 1 - d / POINTER_RADIUS;
              a = Math.min(0.95, a + near * 0.5);
              r += near * 0.5;
            }
          }
        }
        ctx.fillStyle = `rgba(${DUST[0]},${DUST[1]},${DUST[2]},${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const c of clusters) {
        if (!c.alive || c.t < GATHER_MS * 0.82) continue;
        const since = c.t - GATHER_MS * 0.82;
        const appear = Math.min(1, since / 320);
        const fadeStart = GATHER_MS + HOLD_MS;
        const fade = c.t > fadeStart ? 1 - (c.t - fadeStart) / FADE_MS : 1;
        const a = Math.max(0, appear * fade) * 0.85;
        // Lands with a small overshoot, like the tile in the hero.
        const pop = appear < 1 ? 0.6 + 0.5 * appear : 1 + 0.1 * Math.max(0, 1 - (since - 320) / 260);
        const s = c.size * pop;
        ctx.fillStyle = `rgba(${LIME[0]},${LIME[1]},${LIME[2]},${a.toFixed(3)})`;
        square(c.x, c.y, s);
        ctx.fill();
        // One soft ring as it lands.
        const ring = since / 900;
        if (ring < 1) {
          ctx.strokeStyle = `rgba(${LIME[0]},${LIME[1]},${LIME[2]},${(0.35 * (1 - ring)).toFixed(3)})`;
          ctx.lineWidth = 1;
          const rs = s + 22 * ring;
          square(c.x, c.y, rs);
          ctx.stroke();
        }
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const elapsed = Math.min(100, now - last);
      last = now;
      acc += elapsed;
      if (acc < FRAME_MS) return;
      step(acc);
      acc = 0;
      draw();
    };

    const start = () => {
      if (raf || reduce.matches || document.visibilityState !== "visible") return;
      last = performance.now();
      acc = 0;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") start();
      else stop();
    };
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      pointer.seenAt = time;
    };
    const onLeave = () => {
      pointer.active = false;
    };
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resize();
        if (reduce.matches) draw();
      }, 120);
    };
    // Dim once the hero is behind us so the content below reads cleanly.
    let scrollFrame = 0;
    const onScroll = () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        canvas.dataset.dim = window.scrollY > window.innerHeight * 0.7 ? "true" : "false";
      });
    };
    const onMotionPref = () => {
      stop();
      if (reduce.matches) draw();
      else start();
    };

    resize();
    onScroll();
    draw(); // the static scatter; all there is under reduced motion
    start();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    reduce.addEventListener("change", onMotionPref);

    return () => {
      stop();
      clearTimeout(resizeTimer);
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      reduce.removeEventListener("change", onMotionPref);
    };
  }, []);

  return (
    <div aria-hidden="true" className="dust-field">
      <canvas ref={ref} className="dust-field-canvas" />
    </div>
  );
}
