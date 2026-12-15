import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile } from "remotion";
import { T, scene, wordAt } from "./timing";
import { C } from "./theme";
import { clamp } from "./ui/motion";
import { markOf } from "./ui/Footage";
import { Problem } from "./scenes/Problem";
import { Solana } from "./scenes/Solana";
import { CoinGecko } from "./scenes/CoinGecko";
import { Choose, Close, Market, Safety, Scan, Sweep } from "./scenes/Product";

const SCENES: Record<string, React.FC> = { problem: Problem, solana: Solana, coingecko: CoinGecko, scan: Scan, choose: Choose, sweep: Sweep, market: Market, safety: Safety, close: Close };

const LINES = T.scenes.flatMap((s) => s.lines.map((l) => [l.startFrame, l.words[l.words.length - 1].end] as const));
const DUCK: number[] = (() => {
  const v = new Array<number>(T.totalFrames + 1).fill(0);
  for (let f = 0; f <= T.totalFrames; f++) {
    let d = 0;
    for (const [a, b] of LINES) d = Math.max(d, interpolate(f, [a - 10, a, b, b + 14], [0, 1, 1, 0], clamp));
    v[f] = d;
  }
  return v;
})();
const musicVolume = (f: number) => {
  const end = T.totalFrames;
  const fadeIn = interpolate(f, [0, 20], [0, 1], clamp);
  const fadeOut = interpolate(f, [end - 60, end], [1, 0], clamp);
  return (0.6 - 0.42 * DUCK[Math.min(end, Math.max(0, f))]) * fadeIn * fadeOut;
};

/** Every sound has a visible cause: a counter, a row landing, a click in the recording, a tick box, the receipt. */
interface Fx { file: string; at: number; vol: number }
function effects(): Fx[] {
  const w = (id: string, word: string, n = 0) => wordAt(id, word, n);
  const sc = (id: string) => scene(id).from;
  const fx: Fx[] = [
    ...[0, 8, 16].map((d) => ({ file: "tick", at: w("problem", "Eight") - 4 + d, vol: 0.3 })),
    { file: "pop", at: w("problem", "Twelve") - 2, vol: 0.32 },
    ...[0, 8, 16].map((d) => ({ file: "tick", at: w("problem", "Two") - 6 + d, vol: 0.26 })),
    ...[0, 8, 16].map((d) => ({ file: "tick", at: w("solana", "less") - 4 + d, vol: 0.28 })),
    { file: "coin", at: w("solana", "two") - 2, vol: 0.35 },
    { file: "typing", at: w("coingecko", "Coin", 2) - 2, vol: 0.16 },
    { file: "pop", at: w("coingecko", "price", 1) - 4, vol: 0.28 }, { file: "pop", at: w("coingecko", "daily") - 4, vol: 0.28 }, { file: "pop", at: w("coingecko", "liquidity") - 4, vol: 0.32 },
    ...[0, 9, 18].map((d) => ({ file: "tick", at: w("coingecko", "seven") - 8 + d, vol: 0.28 })),
    { file: "typing", at: w("coingecko", "Token") - 4, vol: 0.16 },
    { file: "typing", at: w("coingecko", "And", 2) - 4, vol: 0.16 },
    { file: "pop", at: w("coingecko", "stocks,") - 4, vol: 0.26 }, { file: "pop", at: w("coingecko", "reference") - 6, vol: 0.26 }, { file: "pop", at: w("coingecko", "real", 1) - 4, vol: 0.3 },
    { file: "pop", at: sc("scan") + 20, vol: 0.3 },
    { file: "click", at: w("scan", "try") - 4 + Math.round((markOf("demo", "demo.click") - markOf("demo", "demo.press")) / 1.15), vol: 0.4 },
    { file: "click", at: w("choose", "Tick") + 6 + Math.round(22 / 1.5), vol: 0.36 },
    { file: "click", at: w("choose", "Tick") + 6 + Math.round((markOf("pick", "pick.retick") - markOf("pick", "pick.untick") + 22) / 1.5), vol: 0.36 },
    ...["spy", "nvda", "aapl", "tsla", "meta", "gld"].map((k) => ({ file: "click", at: Math.round(w("choose", "gold.") - 4 - (markOf("pick", "pick.gld") - markOf("pick", `pick.${k}`)) / 1.7), vol: 0.3 })),
    ...[0, 1, 2, 3, 4].map((i) => { const a = w("sweep", "one") - 4, step = (w("sweep", "wallet.") + 10 - a) / 5; return { file: "click", at: Math.round(a + i * step + 16), vol: 0.34 }; }),
    { file: "print", at: w("sweep", "When") - 2, vol: 0.34 },
    { file: "click", at: w("safety", "trade.") - 2, vol: 0.36 }, { file: "click", at: w("safety", "fee.") - 2, vol: 0.36 },
    { file: "click", at: w("safety", "unticked.") + 2, vol: 0.36 },
    ...["dollar", "Sol,", "staked", "stocks"].map((x) => ({ file: "pop", at: w("safety", x) - 4, vol: 0.26 })),
    { file: "seal", at: w("close", "Turn") - 17, vol: 0.5 },
  ];
  return fx.filter((x) => x.at >= 0 && x.at < T.totalFrames);
}

export const Film: React.FC = () => (
  <AbsoluteFill style={{ background: C.ink }}>
    {T.scenes.map((s) => {
      const S = SCENES[s.id];
      return S ? <Sequence key={s.id} from={s.from} durationInFrames={s.durationInFrames} name={s.id}><S /></Sequence> : null;
    })}
    <Audio src={staticFile("audio/music.mp3")} volume={musicVolume} />
    {T.scenes.flatMap((s) => s.lines).map((l, i) => (
      <Sequence key={`vo${i}`} from={l.startFrame} durationInFrames={l.durationFrames} name={`vo ${l.text.slice(0, 18)}`}>
        <Audio src={staticFile(l.file)} volume={1} />
      </Sequence>
    ))}
    {effects().map((x, i) => (
      <Sequence key={`fx${i}`} from={x.at} durationInFrames={90} name={`fx ${x.file}`}>
        <Audio src={staticFile(`audio/sfx/${x.file}.mp3`)} volume={x.vol} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
