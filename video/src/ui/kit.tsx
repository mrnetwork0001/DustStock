import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame } from "remotion";
import { C, display, mono, sans } from "../theme";
import { clamp } from "./motion";

/** Two grounds: ink (the site) and bone. Text is bone on ink, ink on bone. */
export type Mode = "ink" | "bone";
export const ON = (m: Mode) => (m === "ink" ? { bg: C.ink, fg: C.bone, dim: C.faint, mute: C.mute, panel: C.panel, line: C.line } : { bg: C.bone, fg: C.boneInk, dim: "#9a9688", mute: C.boneMute, panel: "#fbf9f2", line: C.boneLine });

const out = (t: number) => 1 - Math.pow(1 - t, 4);
export const ease = (f: number, a: number, d = 18) => interpolate(f, [a, a + d], [0, 1], { ...clamp, easing: out });
export const springAt = (f: number, at: number, damping = 16, stiffness = 140) => spring({ frame: f - at, fps: 30, config: { damping, stiffness, mass: 0.8 } });

/** A shot: shown for scene-local frames [from, to). Hard cut. */
export const Shot: React.FC<{ from: number; to?: number; mode: Mode; children: React.ReactNode }> = ({ from, to, mode, children }) => {
  const f = useCurrentFrame();
  if (f < from || (to != null && f >= to)) return null;
  return <AbsoluteFill style={{ background: ON(mode).bg, color: ON(mode).fg, fontFamily: sans, overflow: "hidden" }}>{children}</AbsoluteFill>;
};

function mix(a: string, b: string, t: number) {
  const h = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const [x, y] = [h(a), h(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`;
}

/** One sentence. Words arrive dim and fill as they are spoken (`times` = scene-local frame per word). */
export const Line: React.FC<{ text: string; at: number; every?: number; times?: number[]; mode: Mode; size?: number; x?: number | "center"; y: number; width?: number; accent?: Record<string, string>; serif?: boolean }> = ({ text, at, every = 4, times, mode, size = 54, x = "center", y, width = 1500, accent = {}, serif }) => {
  const f = useCurrentFrame();
  const c = ON(mode);
  const words = text.split(" ");
  const center = x === "center";
  const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9$%.'-]/g, "").replace(/\.$/, "");
  const acc = Object.fromEntries(Object.entries(accent).map(([k, v]) => [norm(k), v]));
  return (
    <div style={{ position: "absolute", left: center ? (1920 - width) / 2 : x, top: y, width, textAlign: center ? "center" : "left", fontFamily: serif ? display : sans, fontWeight: 400, fontSize: size, letterSpacing: serif ? "-0.02em" : "-0.025em", lineHeight: 1.16 }}>
      {words.map((w, i) => {
        const t = times?.[i] ?? at + i * every;
        const p = ease(f, t - 6, 10);
        const fill = ease(f, t, 8);
        const a = acc[norm(w)];
        return <span key={i} style={{ display: "inline-block", marginRight: "0.26em", opacity: p, transform: `translateY(${(1 - p) * 10}px)`, color: fill < 1 ? mix(c.dim, a ?? c.fg, fill) : a ?? c.fg }}>{w}</span>;
      })}
    </div>
  );
};

/** Small mono label (sources, dates, "illustration"). */
export const Meta: React.FC<{ children: React.ReactNode; mode: Mode; style?: React.CSSProperties; size?: number }> = ({ children, mode, style, size = 20 }) => (
  <span style={{ fontFamily: mono, fontSize: size, letterSpacing: "0.02em", color: ON(mode).mute, ...style }}>{children}</span>
);
export const MetaAt: React.FC<{ children: React.ReactNode; mode: Mode; x?: number; y: number; at?: number; center?: boolean; size?: number }> = ({ children, mode, x = 0, y, at = 0, center, size }) => {
  const f = useCurrentFrame();
  return <div style={{ position: "absolute", left: center ? 0 : x, right: center ? 0 : undefined, top: y, textAlign: center ? "center" : "left", opacity: ease(f, at, 12) }}><Meta mode={mode} size={size}>{children}</Meta></div>;
};

/** A number that counts up to its value and settles. */
export const Count: React.FC<{ to: number; at: number; dur?: number; fmt: (n: number) => string; style?: React.CSSProperties }> = ({ to, at, dur = 26, fmt, style }) => {
  const f = useCurrentFrame();
  const p = interpolate(f, [at, at + dur], [0, 1], { ...clamp, easing: (t) => 1 - Math.pow(1 - t, 3) });
  return <span style={{ fontFamily: mono, fontVariantNumeric: "tabular-nums", ...style, opacity: (f >= at - 2 ? 1 : 0) * ((style?.opacity as number) ?? 1) }}>{fmt(to * p)}</span>;
};

/** A tick box. Ticks at `at`; unticks at `off` if given. */
export const TickBox: React.FC<{ at: number; off?: number; size?: number; mode: Mode; color?: string; check?: string }> = ({ at, off, size = 40, mode, color = C.lime, check = C.ink }) => {
  const f = useCurrentFrame();
  const on = f >= at && (off == null || f < off);
  const p = on ? springAt(f, at, 13, 200) : off != null && f >= off ? 1 - ease(f, off, 6) : 0;
  const c = ON(mode);
  return (
    <div style={{ width: size, height: size, borderRadius: size * 0.24, boxShadow: `inset 0 0 0 2px ${on ? color : c.dim}`, background: on ? color : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transform: `scale(${on ? 0.86 + 0.14 * Math.min(1, p) : 1})` }}>
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" style={{ opacity: on ? 1 : Math.max(0, p) }}>
        <path d="M4.5 12.5l5 5L19.5 7" fill="none" stroke={check} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={24} strokeDashoffset={on ? 24 * (1 - Math.min(1, ease(f, at, 7))) : 0} />
      </svg>
    </div>
  );
};

// Deterministic noise for the specks.
const rnd = (i: number, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

/**
 * The film's character: loose sand specks. They drift; with `gather` (0..1) each one travels to its
 * place inside `block`; `solid` (0..1) then turns the block into one piece of lime.
 */
export const Specks: React.FC<{ n?: number; seed?: number; area?: { x: number; y: number; w: number; h: number }; gather?: number; block?: { x: number; y: number; w: number; h: number }; solid?: number; appear?: number; every?: number; color?: string; fall?: boolean; maxR?: number; opacity?: number }> = ({ n = 60, seed = 1, area = { x: 0, y: 0, w: 1920, h: 1080 }, gather = 0, block, solid = 0, appear = 0, every = 0, color = C.dust, fall, maxR = 9, opacity = 1 }) => {
  const f = useCurrentFrame();
  const cols = block ? Math.max(1, Math.round(Math.sqrt((n * block.w) / block.h))) : 1;
  const rows = Math.ceil(n / cols);
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}>
      {Array.from({ length: n }).map((_, i) => {
        const t0 = appear + i * every;
        const a = ease(f, t0, 14);
        if (a <= 0) return null;
        const r = 2.5 + rnd(i, seed) * (maxR - 2.5);
        const x0 = area.x + rnd(i, seed + 1) * area.w + Math.sin(f / (38 + rnd(i, 5) * 30) + i) * 14;
        let y0 = area.y + rnd(i, seed + 2) * area.h + Math.cos(f / (44 + rnd(i, 6) * 30) + i * 2) * 10;
        if (fall) y0 -= (1 - springAt(f, t0, 15, 70)) * 500;
        let x = x0, y = y0, rr = r;
        if (block && gather > 0) {
          const gi = Math.min(1, Math.max(0, gather * 1.6 - rnd(i, 9) * 0.6));
          const g = 1 - Math.pow(1 - gi, 3);
          const tx = block.x + ((i % cols) + 0.5) * (block.w / cols);
          const ty = block.y + block.h - (Math.floor(i / cols) + 0.5) * (block.h / rows);
          x = x0 + (tx - x0) * g; y = y0 + (ty - y0) * g; rr = r + (Math.min(block.w / cols, block.h / rows) * 0.42 - r) * g;
        }
        return <circle key={i} cx={x} cy={y} r={rr} fill={color} opacity={a * opacity * (0.45 + rnd(i, 3) * 0.55) * (1 - solid)} />;
      })}
      {block && solid > 0 ? <rect x={block.x} y={block.y} width={block.w} height={block.h} rx={Math.min(block.w, block.h) * 0.16} fill={C.lime} opacity={solid} /> : null}
    </svg>
  );
};

/** DustStock's mark (public/icon.svg, without the tile): three rising bars, dust to solid. `p` 0..1 assembles it. */
const DOTS: [number, number, number, number][] = [[106, 394, 17, 1], [151, 396, 17, 1], [103, 349, 17, 1], [150, 351, 17, 1], [109, 305, 16, 1], [153, 301, 14, 1], [118, 256, 11, 0.75], [157, 238, 8, 0.5], [234, 268, 17, 1], [279, 266, 17, 1], [232, 223, 16, 1], [280, 220, 15, 1], [246, 178, 11, 0.75]];
export const LogoMark: React.FC<{ h: number; at?: number; style?: React.CSSProperties }> = ({ h, at = -100, style }) => {
  const f = useCurrentFrame();
  const bar = (d: number) => springAt(f, at + d, 15, 120);
  return (
    <svg viewBox="72 80 376 352" width={(h * 376) / 352} height={h} style={{ overflow: "visible", ...style }}>
      {DOTS.map(([cx, cy, r, o], i) => {
        const p = springAt(f, at + i * 2, 14, 90);
        const sx = cx + (rnd(i, 21) - 0.5) * 900, sy = cy - 300 - rnd(i, 22) * 500;
        return <circle key={i} cx={sx + (cx - sx) * p} cy={sy + (cy - sy) * p} r={r} fill={C.dust} opacity={o * Math.min(1, p * 2)} />;
      })}
      <rect x={208} y={416 - 120 * bar(16)} width={96} height={120 * bar(16)} rx={20} fill={C.lime} />
      <rect x={336} y={416 - 320 * bar(22)} width={96} height={320 * bar(22)} rx={20} fill={C.lime} />
    </svg>
  );
};
export const Wordmark: React.FC<{ size: number; color?: string; style?: React.CSSProperties }> = ({ size, color = C.bone, style }) => (
  <span style={{ fontFamily: display, fontSize: size, letterSpacing: "-0.02em", lineHeight: 1, color, ...style }}><span style={{ fontStyle: "italic", fontWeight: 400 }}>Dust</span><span style={{ fontWeight: 500 }}>Stock</span></span>
);

/** Official logo files (public/logos): CoinGecko's from its brand kit, Solana's from solana.com's branding folder. Never stretched or recoloured, except Solana's wordmark set dark for light cards. */
export const LOGO = { coingecko: "logos/coingecko.png", coingeckoMark: "logos/coingecko-mark.png", solanaWhite: "logos/solana-white.svg", solanaDark: "logos/solana-dark.svg", solanaMark: "logos/solana-mark.svg" } as const;
export const Brand: React.FC<{ src: string; h: number; style?: React.CSSProperties }> = ({ src, h, style }) => (
  <Img src={staticFile(src)} style={{ height: h, width: "auto", display: "inline-block", verticalAlign: "middle", ...style }} />
);
/** A logo centred above a title card's line, fading in with it. */
export const BrandAbove: React.FC<{ src: string; h: number; y: number; at: number }> = ({ src, h, y, at }) => {
  const f = useCurrentFrame();
  const p = ease(f, at - 6, 14);
  return <div style={{ position: "absolute", left: 0, right: 0, top: y + (1 - p) * 14, textAlign: "center", opacity: p }}><Brand src={src} h={h} /></div>;
};

/** "Powered by CoinGecko API", worded per CoinGecko's attribution guide, with the CoinGecko mark beside it. */
export const Attribution: React.FC<{ mode: Mode; x?: number; y: number; right?: number; size?: number; center?: boolean }> = ({ mode, x, y, right, size = 22, center }) => (
  <div style={{ position: "absolute", left: center ? 0 : x, right: center ? 0 : right, top: y - size * 0.25, textAlign: center ? "center" : undefined, fontFamily: sans, fontSize: size, lineHeight: 1.5, color: ON(mode).mute }}><Brand src={LOGO.coingeckoMark} h={size * 1.5} style={{ marginRight: size * 0.45, marginTop: -size * 0.12 }} />Powered by <span style={{ color: ON(mode).fg, fontWeight: 600 }}>CoinGecko API</span></div>
);

export const usd = (n: number, d = 2) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export { mix };
