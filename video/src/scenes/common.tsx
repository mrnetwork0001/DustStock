import { useCurrentFrame } from "remotion";
import { scene, wordAt } from "../timing";

/** Scene-local frame and word cues: rel("word", n) is when the nth "word" is spoken, scene-local. */
export function useCue(id: string) {
  const s = scene(id);
  const f = useCurrentFrame();
  const rel = (w: string, n = 0) => wordAt(id, w, n) - s.from;
  return { s, f, rel, dur: s.durationInFrames };
}
export const REC = "Live site · 15 Dec 2026, 06:09 UTC";
export const DEMO = "demo wallet: real tokens, live prices, pretend balances";
