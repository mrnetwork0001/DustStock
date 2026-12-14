"use client";

/**
 * SweepReceipt - the card shown after a sweep finishes.
 * "5 forgotten coins became $21.67 of NVIDIA", with the transaction link(s), and a
 * matching 1200x630 image (drawn by hand on a canvas at 2x) that can be saved or shared.
 *
 * Props are plain values, so any caller can mount it:
 *
 *   <SweepReceipt
 *     coinCount={5}
 *     holdings={[{ symbol: "NVDAx", name: "NVIDIA", amount: 0.1204, valueUsd: 21.67 }]}
 *     signatures={["5h3k..."]}
 *     mode="real"
 *     date={new Date()}
 *   />
 *
 * Honesty rules this component keeps:
 * - It shows only what is passed in. A null `valueUsd` means no dollar figure anywhere
 *   (the amount is shown instead); a null `amount` means no amount.
 * - `mode: "demo"` marks the card AND the image as a demo preview where nothing was
 *   sent, words the sentence as "would become", and never shows transaction links,
 *   even if signatures are passed by mistake.
 * - The CoinGecko credit appears whenever a dollar value is shown.
 *
 * `holdings[].name` is used inside the sentence ("$21.67 of {name}"), so pass the
 * plain-English name you want read out: "NVIDIA", "gold", "S&P 500".
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COINGECKO_API_URL } from "@/components/Attribution";
import { formatAmount, formatUsd } from "@/components/format";
import { LogoMark, Wordmark } from "@/components/landing/LogoMark";
import { solscanTxUrl } from "@/components/swap";
import { TokenLogo } from "@/components/TokenLogo";
import "./sweep-receipt.css";

export interface SweepReceiptHolding {
  /** Ticker, e.g. "NVDAx". */
  symbol: string;
  /** Plain-English name used in the sentence, e.g. "NVIDIA", "gold". */
  name: string;
  /** Units received, or null when unknown. */
  amount: number | null;
  /** Live dollar value, or null when unknown (no dollar figure is shown then). */
  valueUsd: number | null;
  iconUrl?: string | null;
}

export interface SweepReceiptProps {
  /** Coins that were actually swapped. */
  coinCount: number;
  /** One or two holdings (a sweep can be split between two). */
  holdings: SweepReceiptHolding[];
  /** Solana transaction signatures. Ignored in demo mode. */
  signatures: string[];
  /** "demo" = nothing was sent; the card and image say so. */
  mode: "real" | "demo";
  /** When the sweep finished. Left out of the card when not given. */
  date?: Date;
  /** Host printed on the image, e.g. "duststock.app". Defaults to the current site. */
  siteHost?: string;
  className?: string;
}

/* ------------------------------------------------------------------ wording */

interface Phrase {
  text: string;
  accent: boolean;
}

const NBSP = "\u00a0";

function holdingPhrase(h: SweepReceiptHolding): string {
  if (h.valueUsd != null && Number.isFinite(h.valueUsd)) {
    // The name stays on one line ("S&P 500" never splits).
    return `${formatUsd(h.valueUsd)} of ${h.name.trim().replace(/ +/g, NBSP)}`;
  }
  if (h.amount != null && Number.isFinite(h.amount)) {
    return `${formatAmount(h.amount)}${NBSP}${h.symbol}`;
  }
  return h.name;
}

function coinsPhrase(coinCount: number): string {
  if (!Number.isFinite(coinCount) || coinCount < 1) return "Your forgotten coins";
  const n = Math.floor(coinCount);
  return n === 1 ? "1 forgotten coin" : `${n.toLocaleString("en-US")} forgotten coins`;
}

/** The sentence, split so the outcome can be set in the accent colour. */
function buildSentence(
  coinCount: number,
  holdings: SweepReceiptHolding[],
  demo: boolean
): Phrase[] {
  const out: Phrase[] = [
    { text: coinsPhrase(coinCount), accent: false },
    { text: demo ? "would become" : "became", accent: false },
  ];
  if (holdings.length === 0) {
    out.push({ text: "something solid", accent: true });
    return out;
  }
  holdings.forEach((h, i) => {
    if (i > 0) out.push({ text: i === holdings.length - 1 ? "and" : ",", accent: false });
    out.push({ text: holdingPhrase(h), accent: true });
  });
  return out;
}

function sentenceText(parts: Phrase[]): string {
  return parts
    .map((p) => p.text)
    .join(" ")
    .replace(/ ,/g, ",")
    .replace(/\u00a0/g, " ");
}

function shortSignature(sig: string): string {
  return sig.length > 12 ? `${sig.slice(0, 4)}...${sig.slice(-4)}` : sig;
}

function formatDate(date: Date | undefined): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/* ------------------------------------------------------- the dust specks */

interface Speck {
  /** 0..1 along the strip (1 = right next to the solid block). */
  x: number;
  /** -1..1 around the centre line. */
  y: number;
  /** Relative size, 1 = a full coin. */
  r: number;
  opacity: number;
}

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_COIN_SPECKS = 12;

/**
 * One large speck per coin (capped), each trailing a few smaller ones. Loose and
 * scattered on the left, pulled into line as they near the solid block on the right.
 * Seeded, so the card and the image show the same arrangement.
 */
function makeSpecks(coinCount: number, seed: number): Speck[] {
  const rand = mulberry32(seed);
  const coins = Math.max(1, Math.min(MAX_COIN_SPECKS, Math.floor(coinCount) || 1));
  const specks: Speck[] = [];
  for (let i = 0; i < coins; i++) {
    const t = (i + 0.5) / coins;
    const x = Math.min(0.97, Math.max(0.03, t * 0.94 + (rand() - 0.5) * (0.5 / coins)));
    const spread = 1 - x * 0.9;
    const y = (rand() - 0.5) * 2 * spread;
    specks.push({ x, y, r: 0.8 + rand() * 0.35, opacity: 1 });
    // A sweep of one or two coins still gets a visible trail of dust.
    const extras = 2 + Math.floor(rand() * 2) + (coins < 4 ? 4 - coins : 0);
    for (let k = 0; k < extras; k++) {
      const ex = Math.min(0.99, Math.max(0.01, x + (rand() - 0.5) * (0.9 / coins + 0.05)));
      const eSpread = 1 - ex * 0.85;
      specks.push({
        x: ex,
        y: Math.max(-1, Math.min(1, y * 0.5 + (rand() - 0.5) * 2 * eSpread)),
        r: 0.22 + rand() * 0.3,
        opacity: 0.4 + rand() * 0.4,
      });
    }
  }
  return specks;
}

/* --------------------------------------------------------- canvas drawing */

const INK = "#0a0f0d";
const PANEL = "#101815";
const LINE = "#25342e";
const BONE = "#f1eee4";
const MUTE = "#a3afa8";
const LIME = "#c8f751";
const DUST = "#e8d9a8";

const IMG_W = 1200;
const IMG_H = 630;
const IMG_SCALE = 2;

interface ReceiptData {
  coinCount: number;
  holdings: SweepReceiptHolding[];
  signatures: string[];
  demo: boolean;
  dateLabel: string | null;
  host: string;
  seed: number;
}

interface FontFamilies {
  display: string;
  sans: string;
  mono: string;
}

/** The real family names next/font generated, read from the CSS variables on <html>. */
function readFontFamilies(): FontFamilies {
  const cs = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => {
    const v = cs.getPropertyValue(name).trim();
    return v ? `${v}, ${fallback}` : fallback;
  };
  return {
    display: pick("--font-fraunces", 'Georgia, "Times New Roman", serif'),
    sans: pick("--font-manrope", "system-ui, -apple-system, Helvetica, Arial, sans-serif"),
    mono: pick("--font-dm-mono", 'ui-monospace, "SF Mono", Menlo, monospace'),
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      }
    );
  });
}

/** Make sure every face the image uses is loaded before anything is measured or drawn. */
async function loadFonts(f: FontFamilies): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const faces = [
    `400 64px ${f.display}`,
    `italic 400 64px ${f.display}`,
    `500 30px ${f.display}`,
    `italic 400 30px ${f.display}`,
    `600 18px ${f.sans}`,
    `800 22px ${f.sans}`,
    `400 16px ${f.mono}`,
    `500 16px ${f.mono}`,
  ];
  await withTimeout(
    Promise.all(faces.map((face) => document.fonts.load(face, "Dust $0123 became"))),
    4000
  );
  await withTimeout(document.fonts.ready, 2000);
}

/** Token icon for the canvas. Resolves null on any problem, so the export can never fail on it. */
function loadIcon(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (value: HTMLImageElement | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 2500);
    // Without CORS approval from the icon host the image errors here instead of
    // tainting the canvas later.
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  // Newer canvas feature; where it is missing the labels are simply set a little tighter.
  if ("letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
  }
}

/** The DustStock mark, same geometry as LogoMark.tsx (viewBox 72 80 376 352). */
function drawLogoMark(ctx: CanvasRenderingContext2D, x: number, y: number, height: number) {
  const s = height / 352;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.translate(-72, -80);
  const dots: [number, number, number, number][] = [
    [106, 394, 17, 1],
    [151, 396, 17, 1],
    [103, 349, 17, 1],
    [150, 351, 17, 1],
    [109, 305, 16, 1],
    [153, 301, 14, 1],
    [118, 256, 11, 0.75],
    [157, 238, 8, 0.5],
    [234, 268, 17, 1],
    [279, 266, 17, 1],
    [232, 223, 16, 1],
    [280, 220, 15, 1],
    [246, 178, 11, 0.75],
  ];
  ctx.fillStyle = DUST;
  for (const [cx, cy, r, o] of dots) {
    ctx.globalAlpha = o;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = LIME;
  roundRectPath(ctx, 208, 296, 96, 120, 20);
  ctx.fill();
  roundRectPath(ctx, 336, 96, 96, 320, 20);
  ctx.fill();
  ctx.restore();
}

interface Word {
  text: string;
  accent: boolean;
  width: number;
}

function drawReceipt(
  ctx: CanvasRenderingContext2D,
  data: ReceiptData,
  fonts: FontFamilies,
  icons: (HTMLImageElement | null)[]
) {
  const { demo } = data;
  const X0 = 76;
  const X1 = IMG_W - 76;

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  setSpacing(ctx, 0);

  // Page and the raised card on it.
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, IMG_W, IMG_H);
  roundRectPath(ctx, 24, 24, IMG_W - 48, IMG_H - 48, 34);
  ctx.fillStyle = PANEL;
  ctx.fill();

  ctx.save();
  roundRectPath(ctx, 24, 24, IMG_W - 48, IMG_H - 48, 34);
  ctx.clip();
  // A little lime light where the dust comes to rest.
  const glow = ctx.createRadialGradient(X1 - 120, 440, 0, X1 - 120, 440, 420);
  glow.addColorStop(0, "rgba(200, 247, 81, 0.10)");
  glow.addColorStop(1, "rgba(200, 247, 81, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, IMG_W, IMG_H);
  // Faint loose dust in the air.
  const air = mulberry32(data.seed ^ 0x9e3779b9);
  ctx.fillStyle = DUST;
  for (let i = 0; i < 46; i++) {
    const ax = 40 + air() * (IMG_W - 80);
    const ay = 40 + air() * (IMG_H - 80);
    ctx.globalAlpha = 0.05 + air() * 0.09;
    ctx.beginPath();
    ctx.arc(ax, ay, 0.8 + air() * 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  roundRectPath(ctx, 24.5, 24.5, IMG_W - 49, IMG_H - 49, 34);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Brand.
  const markH = 34;
  drawLogoMark(ctx, X0, 72, markH);
  let bx = X0 + (markH * 376) / 352 + 13;
  ctx.fillStyle = BONE;
  ctx.font = `italic 400 31px ${fonts.display}`;
  ctx.fillText("Dust", bx, 101);
  bx += ctx.measureText("Dust").width + 1;
  ctx.font = `500 31px ${fonts.display}`;
  ctx.fillText("Stock", bx, 101);

  // Label, top right.
  ctx.textAlign = "right";
  ctx.font = `400 14px ${fonts.mono}`;
  setSpacing(ctx, 2.2);
  let labelRight = X1;
  if (data.dateLabel) {
    ctx.fillStyle = MUTE;
    ctx.fillText(data.dateLabel.toUpperCase(), labelRight, 98);
    labelRight -= ctx.measureText(data.dateLabel.toUpperCase()).width + 22;
  }
  ctx.fillStyle = demo ? DUST : MUTE;
  ctx.fillText(demo ? "DEMO PREVIEW" : "SWEEP RECEIPT", labelRight, 98);
  setSpacing(ctx, 0);
  ctx.textAlign = "left";

  // The sentence. Shrinks until it fits three lines.
  const parts = buildSentence(data.coinCount, data.holdings, demo);
  const maxW = X1 - X0;
  const top = 148;
  const maxH = 232;
  let size = 76;
  let lines: Word[][] = [];
  let spaceW = 0;
  const fontFor = (accent: boolean, px: number) =>
    `${accent ? "italic " : ""}400 ${px}px ${fonts.display}`;
  for (; size >= 34; size -= 2) {
    ctx.font = fontFor(false, size);
    spaceW = ctx.measureText(" ").width;
    const words: Word[] = [];
    for (const p of parts) {
      ctx.font = fontFor(p.accent, size);
      for (const w of p.text.split(/ +/).filter(Boolean)) {
        words.push({ text: w, accent: p.accent, width: ctx.measureText(w).width });
      }
    }
    lines = [];
    let line: Word[] = [];
    let lineW = 0;
    for (const w of words) {
      const glue = w.text === "," ? 0 : spaceW;
      const next = line.length === 0 ? w.width : lineW + glue + w.width;
      if (line.length > 0 && next > maxW) {
        lines.push(line);
        line = [w];
        lineW = w.width;
      } else {
        line.push(w);
        lineW = next;
      }
    }
    if (line.length) lines.push(line);
    const widest = Math.max(
      ...lines.map((l) => l.reduce((sum, w, i) => sum + w.width + (i ? spaceW : 0), 0))
    );
    if (lines.length <= 3 && lines.length * size * 1.1 <= maxH && widest <= maxW) break;
  }
  const lineH = size * 1.1;
  // Sit the sentence in the middle of its space when it is short.
  let baseline = top + (maxH - lines.length * lineH) / 2 + size * 0.84;
  for (const l of lines) {
    let x = X0;
    l.forEach((w, i) => {
      if (i > 0 && w.text !== ",") x += spaceW;
      ctx.font = fontFor(w.accent, size);
      ctx.fillStyle = w.accent ? LIME : BONE;
      ctx.fillText(w.text, x, baseline);
      x += w.width;
    });
    baseline += lineH;
  }

  // The strip: loose dust on the left, the solid holding(s) on the right.
  const stripMid = 446;
  const blockH = 76;
  const blockTop = stripMid - blockH / 2;
  const blocks = data.holdings.map((h, i) => {
    const amountText =
      h.amount != null && Number.isFinite(h.amount) ? formatAmount(h.amount) : null;
    ctx.font = `800 22px ${fonts.sans}`;
    const symW = ctx.measureText(h.symbol).width;
    ctx.font = `500 16px ${fonts.mono}`;
    const amtW = amountText ? ctx.measureText(amountText).width : 0;
    const icon = icons[i] ?? null;
    const textW = Math.max(symW, amtW);
    const width = Math.max(176, 24 + (icon ? 52 : 0) + textW + 26);
    return { h, amountText, icon, width };
  });
  const gap = 14;
  const blocksW = blocks.reduce((sum, b) => sum + b.width, 0) + gap * Math.max(0, blocks.length - 1);
  const blocksLeft = blocks.length ? X1 - blocksW : X1;

  const specks = makeSpecks(data.coinCount, data.seed);
  const speckLeft = X0 + 10;
  const speckRight = blocksLeft - 30;
  ctx.fillStyle = DUST;
  for (const s of specks) {
    ctx.globalAlpha = s.opacity;
    ctx.beginPath();
    ctx.arc(
      speckLeft + s.x * (speckRight - speckLeft),
      stripMid + s.y * 30,
      s.r * 11,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  let cursor = blocksLeft;
  for (const b of blocks) {
    roundRectPath(ctx, cursor, blockTop, b.width, blockH, 20);
    if (demo) {
      // Not solid: nothing has settled in a demo.
      ctx.save();
      ctx.fillStyle = "rgba(200, 247, 81, 0.07)";
      ctx.fill();
      ctx.setLineDash([7, 6]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = LIME;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = LIME;
      ctx.fill();
    }
    let tx = cursor + 24;
    if (b.icon) {
      const d = 40;
      const iy = stripMid - d / 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(tx + d / 2, stripMid, d / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = INK;
      ctx.fillRect(tx, iy, d, d);
      ctx.drawImage(b.icon, tx, iy, d, d);
      ctx.restore();
      tx += 52;
    }
    ctx.fillStyle = demo ? LIME : INK;
    ctx.font = `800 22px ${fonts.sans}`;
    if (b.amountText) {
      ctx.fillText(b.h.symbol, tx, stripMid - 5);
      ctx.font = `500 16px ${fonts.mono}`;
      ctx.globalAlpha = demo ? 0.85 : 0.78;
      ctx.fillText(b.amountText, tx, stripMid + 20);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillText(b.h.symbol, tx, stripMid + 8);
    }
    cursor += b.width + gap;
  }

  // Rule above the footer. In a demo it is a hazard-striped band instead.
  const ruleY = 516;
  if (demo) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(X0, ruleY - 5, X1 - X0, 10);
    ctx.clip();
    ctx.strokeStyle = DUST;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    for (let x = X0 - 20; x < X1 + 20; x += 12) {
      ctx.beginPath();
      ctx.moveTo(x, ruleY + 7);
      ctx.lineTo(x + 12, ruleY - 7);
      ctx.stroke();
    }
    ctx.restore();
  } else {
    ctx.fillStyle = LINE;
    ctx.fillRect(X0, ruleY, X1 - X0, 1);
  }

  // Footer, left: what happened on the network.
  const hasUsd = data.holdings.some((h) => h.valueUsd != null && Number.isFinite(h.valueUsd));
  const footTop = 553;
  if (demo) {
    ctx.fillStyle = DUST;
    ctx.font = `600 19px ${fonts.sans}`;
    ctx.fillText("Demo preview - nothing was sent from any wallet.", X0, footTop);
  } else if (data.signatures.length > 0) {
    const shown = data.signatures.slice(0, 3).map(shortSignature).join("   ");
    const extra = data.signatures.length > 3 ? `   +${data.signatures.length - 3} more` : "";
    ctx.font = `400 14px ${fonts.mono}`;
    setSpacing(ctx, 2.2);
    ctx.fillStyle = MUTE;
    const label = data.signatures.length === 1 ? "SOLANA TRANSACTION" : "SOLANA TRANSACTIONS";
    ctx.fillText(label, X0, footTop - 2);
    const labelW = ctx.measureText(label).width;
    setSpacing(ctx, 0);
    ctx.font = `400 17px ${fonts.mono}`;
    ctx.fillStyle = BONE;
    ctx.fillText(shown + extra, X0 + labelW + 18, footTop - 1);
  }
  if (hasUsd) {
    ctx.font = `400 14px ${fonts.mono}`;
    ctx.fillStyle = MUTE;
    ctx.fillText("Price data by CoinGecko", X0, footTop + 27);
  }

  // Footer, right: where to find it.
  if (data.host) {
    ctx.textAlign = "right";
    ctx.font = `500 19px ${fonts.mono}`;
    ctx.fillStyle = BONE;
    ctx.fillText(data.host, X1, footTop + (hasUsd ? 13 : 0));
    ctx.textAlign = "left";
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    } catch {
      resolve(null);
    }
  });
}

/** Draw the receipt image. Tries with token icons, then without, so it always produces a file. */
async function renderReceiptImage(data: ReceiptData): Promise<Blob> {
  const fonts = readFontFamilies();
  const [, ...icons] = await Promise.all([
    loadFonts(fonts),
    ...data.holdings.map((h) => loadIcon(h.iconUrl)),
  ]);
  const attempts: (HTMLImageElement | null)[][] = icons.some(Boolean)
    ? [icons, icons.map(() => null)]
    : [icons];
  for (const attempt of attempts) {
    const canvas = document.createElement("canvas");
    canvas.width = IMG_W * IMG_SCALE;
    canvas.height = IMG_H * IMG_SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    ctx.scale(IMG_SCALE, IMG_SCALE);
    try {
      drawReceipt(ctx, data, fonts, attempt);
    } catch {
      continue;
    }
    const blob = await canvasToBlob(canvas);
    if (blob) return blob;
  }
  throw new Error("Could not draw the receipt image");
}

/* ------------------------------------------------------------- helpers */

function configuredSite(): URL | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return null;
    return url;
  } catch {
    return null;
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the older way
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ----------------------------------------------------------- component */

export function SweepReceipt({
  coinCount,
  holdings,
  signatures,
  mode,
  date,
  siteHost,
  className = "",
}: SweepReceiptProps) {
  const demo = mode === "demo";
  // A demo never carries transaction links, whatever was passed in.
  const sigKey = demo ? "" : signatures.filter(Boolean).join("|");
  const holdingsKey = JSON.stringify(
    holdings.map((h) => [h.symbol, h.name, h.amount, h.valueUsd, h.iconUrl ?? null])
  );
  const dateMs = date ? date.getTime() : null;

  const shown = useMemo(
    () => ({
      holdings: (JSON.parse(holdingsKey) as [string, string, number | null, number | null, string | null][])
        .slice(0, 2)
        .map(
          ([symbol, name, amount, valueUsd, iconUrl]): SweepReceiptHolding => ({
            symbol,
            name,
            amount,
            valueUsd,
            iconUrl,
          })
        ),
      signatures: sigKey ? sigKey.split("|") : [],
    }),
    [holdingsKey, sigKey]
  );

  const parts = useMemo(
    () => buildSentence(coinCount, shown.holdings, demo),
    [coinCount, shown.holdings, demo]
  );
  const sentence = sentenceText(parts);
  const hasUsd = shown.holdings.some((h) => h.valueUsd != null && Number.isFinite(h.valueUsd));
  const dateLabel = dateMs != null ? formatDate(new Date(dateMs)) : null;
  const seed = useMemo(
    () => hashString(`${coinCount}/${holdingsKey}/${sigKey}`),
    [coinCount, holdingsKey, sigKey]
  );
  const specks = useMemo(() => makeSpecks(coinCount, seed), [coinCount, seed]);

  const [site, setSite] = useState<{ host: string; origin: string }>(() => {
    const configured = configuredSite();
    return configured
      ? { host: configured.host, origin: configured.origin }
      : { host: "", origin: "" };
  });
  useEffect(() => {
    if (configuredSite()) return;
    setSite({ host: window.location.host, origin: window.location.origin });
  }, []);
  const host = siteHost?.trim() || site.host;

  /* The image is drawn ahead of time, so Save and Share answer the tap straight away
     (phones only allow sharing right after a tap). */
  const imageRef = useRef<{ key: string; promise: Promise<Blob> } | null>(null);
  const imageKey = `${coinCount}/${holdingsKey}/${sigKey}/${mode}/${dateLabel}/${host}`;
  const getImage = useCallback((): Promise<Blob> => {
    if (imageRef.current?.key === imageKey) return imageRef.current.promise;
    const promise = renderReceiptImage({
      coinCount,
      holdings: shown.holdings,
      signatures: shown.signatures,
      demo,
      dateLabel,
      host,
      seed,
    });
    imageRef.current = { key: imageKey, promise };
    promise.catch(() => {
      if (imageRef.current?.promise === promise) imageRef.current = null;
    });
    return promise;
  }, [imageKey, coinCount, shown, demo, dateLabel, host, seed]);

  const fileName = demo ? "duststock-demo-preview.png" : "duststock-receipt.png";
  const [canShareFile, setCanShareFile] = useState(false);
  useEffect(() => {
    if (!host) return; // wait until the host is known, so the image is drawn once
    void getImage().catch(() => undefined);
  }, [getImage, host]);
  useEffect(() => {
    try {
      const probe = new File([new Blob(["x"], { type: "image/png" })], "receipt.png", {
        type: "image/png",
      });
      setCanShareFile(
        typeof navigator.share === "function" &&
          typeof navigator.canShare === "function" &&
          navigator.canShare({ files: [probe] })
      );
    } catch {
      setCanShareFile(false);
    }
  }, []);

  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState<"save" | "share" | null>(null);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((message: string) => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
    setStatus(message);
    statusTimer.current = setTimeout(() => setStatus(""), 5000);
  }, []);
  useEffect(
    () => () => {
      if (statusTimer.current) clearTimeout(statusTimer.current);
    },
    []
  );

  const shareText = demo
    ? `DustStock demo preview: ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}. Nothing was sent.`
    : `${sentence} on DustStock.`;

  const onSave = async () => {
    setBusy("save");
    try {
      const blob = await getImage();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      say("Image saved. Look in your downloads.");
    } catch {
      say("We couldn't make the image. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const onShare = async () => {
    setBusy("share");
    try {
      const blob = await getImage();
      const file = new File([blob], fileName, { type: "image/png" });
      await navigator.share({ files: [file], title: "DustStock", text: shareText });
      say("Shared.");
    } catch (err) {
      // Closing the share sheet is not an error worth reporting.
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        say("Sharing didn't work here. Save the image instead.");
      }
    } finally {
      setBusy(null);
    }
  };

  const txUrls = shown.signatures.map(solscanTxUrl);
  const onCopy = async () => {
    const ok = await copyText(txUrls.join("\n"));
    say(
      ok
        ? txUrls.length === 1
          ? "Transaction link copied."
          : "Transaction links copied."
        : "Couldn't copy. Open the transaction link and copy it from there."
    );
  };

  const xHref = `https://x.com/intent/post?text=${encodeURIComponent(shareText)}${
    site.origin ? `&url=${encodeURIComponent(site.origin)}` : ""
  }`;

  return (
    <section
      className={`sr-root ${className}`}
      aria-label={demo ? "Sweep receipt, demo preview" : "Sweep receipt"}
    >
      <div className={`sr-card panel ${demo ? "is-demo" : ""}`}>
        {demo && (
          <p className="sr-demo-band">
            <span>Demo preview - nothing was sent</span>
          </p>
        )}

        <div className="sr-head">
          <span className="sr-brand">
            <LogoMark size={22} />
            <Wordmark />
          </span>
          <span className="label-mono sr-kicker">
            Sweep receipt
            {dateLabel && <span className="sr-date">{dateLabel}</span>}
          </span>
        </div>

        <h3 className="sr-headline font-display">
          {parts.map((p, i) => (
            <span key={i}>
              {i > 0 && p.text !== "," ? " " : ""}
              {p.accent ? <em>{p.text}</em> : p.text}
            </span>
          ))}
        </h3>

        <div className="sr-strip">
          <div className="sr-specks" aria-hidden="true">
            {specks.map((s, i) => (
              <span
                key={i}
                className="sr-speck"
                style={
                  {
                    left: `${(s.x * 100).toFixed(2)}%`,
                    top: `${(50 + s.y * 38).toFixed(2)}%`,
                    "--r": `${(s.r * 6.5).toFixed(2)}px`,
                    "--o": s.opacity.toFixed(2),
                    "--dx": `${(-30 - (1 - s.x) * 46 + ((i * 37) % 23)).toFixed(0)}px`,
                    "--dy": `${(((i * 53) % 61) - 30).toFixed(0)}px`,
                    "--i": i,
                  } as React.CSSProperties
                }
              >
                <i />
              </span>
            ))}
          </div>
          <ul
            className="sr-blocks"
            aria-label={demo ? "What you would receive" : "What you received"}
          >
            {shown.holdings.map((h, i) => (
              <li
                key={`${h.symbol}-${i}`}
                className="sr-block"
                style={{ "--i": i } as React.CSSProperties}
              >
                <TokenLogo src={h.iconUrl} symbol={h.symbol} size={30} className="sr-block-logo" />
                <span className="sr-block-text">
                  <span className="sr-block-symbol">{h.symbol}</span>
                  {h.amount != null && Number.isFinite(h.amount) && (
                    <span className="num sr-block-amount">{formatAmount(h.amount)}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="sr-foot">
          <div className="sr-foot-main">
            {demo ? (
              <p className="sr-note">
                This is a preview with sample coins. No transaction was made.
              </p>
            ) : shown.signatures.length === 1 ? (
              <p className="sr-tx">
                <span className="label-mono">Transaction</span>
                <a
                  href={txUrls[0]}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link-rule num sr-tx-link"
                >
                  {shortSignature(shown.signatures[0])}
                  <span className="sr-only"> (opens Solscan)</span>
                </a>
              </p>
            ) : shown.signatures.length > 1 ? (
              <p className="sr-tx">
                <span className="label-mono">Transactions</span>
                <span className="sr-tx-list">
                  {txUrls.map((url, i) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="num sr-tx-num"
                    >
                      <span className="sr-only">Transaction </span>
                      {i + 1}
                      <span className="sr-only"> (opens Solscan)</span>
                    </a>
                  ))}
                </span>
              </p>
            ) : null}
            {hasUsd && (
              <p className="sr-credit">
                Price data by{" "}
                <a
                  href={COINGECKO_API_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link-rule"
                >
                  CoinGecko
                </a>
              </p>
            )}
          </div>
          {host && <span className="num sr-host">{host}</span>}
        </div>
      </div>

      <div className="sr-actions">
        <button
          type="button"
          className="btn-primary"
          onClick={onSave}
          disabled={busy === "save"}
        >
          Save image
        </button>
        {canShareFile && (
          <button
            type="button"
            className="btn-ghost"
            onClick={onShare}
            disabled={busy === "share"}
          >
            Share
          </button>
        )}
        {txUrls.length > 0 && (
          <button type="button" className="btn-ghost" onClick={onCopy}>
            {txUrls.length === 1 ? "Copy link" : "Copy links"}
          </button>
        )}
        <a href={xHref} target="_blank" rel="noopener noreferrer" className="btn-ghost">
          Post on X
        </a>
      </div>

      <p className="sr-status" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}

export default SweepReceipt;
