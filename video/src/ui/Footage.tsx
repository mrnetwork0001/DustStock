import React from "react";
import { Freeze, OffthreadVideo, interpolate, staticFile, useCurrentFrame } from "remotion";
import footage from "../footage.json";
import { C, mono } from "../theme";
import { clamp, soft } from "./motion";

export interface Rect { x: number; y: number; w: number; h: number }
export interface Clip { file: string; width: number; height: number; durationFrames: number; marks?: Record<string, number>; rects?: Record<string, Rect | null> }
const LIB = footage as unknown as Record<string, Clip>;
export const clip = (name: string): Clip => LIB[name];
export const markOf = (name: string, m: string) => clip(name)?.marks?.[m] ?? 0;
export const rectOf = (name: string, r: string): Rect | undefined => clip(name)?.rects?.[r] ?? undefined;
export const PAGE = { w: 1600, h: 900 };

/**
 * A recorded clip of the live site. Scene-local frame `at` shows clip frame `from`; it then plays at
 * `rate` and holds on `stopAt` (or its last frame). Before `at` it holds on `from`.
 */
export const Play: React.FC<{ name: string; at?: number; from?: number; rate?: number; stopAt?: number; style?: React.CSSProperties }> = ({ name, at = 0, from = 0, rate = 1, stopAt, style }) => {
  const f = useCurrentFrame();
  const c = clip(name);
  const last = Math.min(c.durationFrames - 3, stopAt ?? Infinity);
  const local = Math.max(0, Math.min(f - at, Math.floor((last - from) / rate)));
  return (
    <Freeze frame={local}>
      <OffthreadVideo src={staticFile(c.file)} startFrom={Math.max(0, Math.round(from))} playbackRate={rate} muted style={style} />
    </Freeze>
  );
};

export interface Cam { f: number; rect?: Rect; z?: number }
function camAt(f: number, cams: Cam[]) {
  const pts = cams.map((c) => ({ f: c.f, z: c.z ?? 1, cx: c.rect ? c.rect.x + c.rect.w / 2 : PAGE.w / 2, cy: c.rect ? c.rect.y + c.rect.h / 2 : PAGE.h / 2 }));
  if (!pts.length) return { z: 1, cx: PAGE.w / 2, cy: PAGE.h / 2 };
  if (f <= pts[0].f) return pts[0];
  for (let i = 1; i < pts.length; i++) {
    if (f <= pts[i].f) {
      const a = pts[i - 1], b = pts[i];
      const t = interpolate(f, [a.f, b.f], [0, 1], { ...clamp, easing: soft });
      return { z: a.z + (b.z - a.z) * t, cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t };
    }
  }
  return pts[pts.length - 1];
}

/** A plain browser window playing a recorded clip, with a camera that eases between keyframes. */
export const Browser: React.FC<{ name: string; url: string; width: number; left: number; top: number; at?: number; from?: number; rate?: number; stopAt?: number; cams?: Cam[]; enter?: number; light?: boolean }> = ({ name, url, width, left, top, at = 0, from = 0, rate, stopAt, cams = [], enter, light }) => {
  const f = useCurrentFrame();
  const bar = 40;
  const vh = (width * PAGE.h) / PAGE.w;
  const k = width / PAGE.w;
  const cam = camAt(f, cams);
  const s = cam.z;
  const tx = Math.min(0, Math.max(width - PAGE.w * k * s, width / 2 - cam.cx * k * s));
  const ty = Math.min(0, Math.max(vh - PAGE.h * k * s, vh / 2 - cam.cy * k * s));
  const e = enter ?? at;
  const inP = interpolate(f, [e, e + 16], [0, 1], { ...clamp, easing: soft });
  return (
    <div style={{ position: "absolute", left, top, width, height: vh + bar, borderRadius: 18, overflow: "hidden", background: C.ink, boxShadow: light ? `0 0 0 1px ${C.boneLine}, 0 30px 70px rgba(10,15,13,0.18)` : `0 0 0 1px ${C.line}`, opacity: Math.min(1, inP * 1.6), transform: `translateY(${(1 - inP) * 36}px) scale(${0.975 + 0.025 * inP})` }}>
      <div style={{ height: bar, display: "flex", alignItems: "center", gap: 8, padding: "0 18px", background: C.panel, borderBottom: `1px solid ${C.line}` }}>
        {[0, 1, 2].map((i) => <span key={i} style={{ width: 10, height: 10, borderRadius: 5, background: C.line }} />)}
        <div style={{ marginLeft: 14, flex: 1, textAlign: "center", fontFamily: mono, fontSize: 14, color: C.faint, paddingRight: 60 }}>{url}</div>
      </div>
      <div style={{ position: "relative", width, height: vh, overflow: "hidden", background: C.ink }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: PAGE.w, height: PAGE.h, transformOrigin: "0 0", transform: `translate(${tx}px, ${ty}px) scale(${k * s})` }}>
          <Play name={name} at={at} from={from} rate={rate} stopAt={stopAt} style={{ width: PAGE.w, height: PAGE.h }} />
        </div>
      </div>
    </div>
  );
};

/** One region of a recorded clip (page CSS px), shown at `width`. `reveal` 0..1 uncovers it from the top, like paper leaving a printer. */
export const Crop: React.FC<{ name: string; rect: Rect; width: number; left: number; top: number; at?: number; from?: number; stopAt?: number; reveal?: number; radius?: number; page?: { w: number; h: number } }> = ({ name, rect, width, left, top, at, from, stopAt, reveal = 1, radius = 18, page = PAGE }) => {
  const k = width / rect.w;
  const h = rect.h * k;
  return (
    <div style={{ position: "absolute", left, top, width, height: h * reveal, overflow: "hidden", borderRadius: radius, background: C.ink }}>
      <div style={{ position: "absolute", left: -rect.x * k, top: -rect.y * k, width: page.w, height: page.h, transformOrigin: "0 0", transform: `scale(${k})` }}>
        <Play name={name} at={at} from={from} stopAt={stopAt} style={{ width: page.w, height: page.h }} />
      </div>
    </div>
  );
};

/** A phone outline around the phone recording (390x844 CSS px at device scale 3). */
export const Phone: React.FC<{ name: string; height: number; left: number; top: number; at?: number; from?: number; rate?: number }> = ({ name, height, left, top, at, from, rate }) => {
  const f = useCurrentFrame();
  const w = (height * 390) / 844;
  const p = interpolate(f, [at ?? 0, (at ?? 0) + 16], [0, 1], { ...clamp, easing: soft });
  return (
    <div style={{ position: "absolute", left, top: top + (1 - p) * 40, width: w + 20, height: height + 20, borderRadius: 54, background: "#060908", boxShadow: `0 0 0 2px ${C.line}`, padding: 10, opacity: Math.min(1, p * 1.6) }}>
      <div style={{ width: w, height, borderRadius: 44, overflow: "hidden", background: C.ink }}>
        <Play name={name} at={at} from={from} rate={rate} style={{ width: w, height }} />
      </div>
    </div>
  );
};
