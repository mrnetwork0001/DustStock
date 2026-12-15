import React from "react";
import scan from "../../data/scan-summary.json";
import { C, mono, sans } from "../theme";
import { Count, Line, MetaAt, Shot, Specks, ease, usd } from "../ui/kit";
import { useCue } from "./common";

const R = scan.byReason as Record<string, number>;
const sum = (re: RegExp) => Object.entries(R).filter(([k]) => re.test(k)).reduce((n, [, v]) => n + v, 0);
export const SCAN = {
  total: scan.summary.totalTokens,
  sell: scan.summary.sweepableCount,
  sellUsd: scan.summary.sweepableTotalUsd,
  noMarket: sum(/No active market/), fee: sum(/less than the fee/), thin: sum(/Almost nobody/),
  core: sum(/^core/), unchecked: sum(/Not checked/),
  short: `${scan.address.slice(0, 4)}...${scan.address.slice(-4)}`,
  when: "15 Dec 2026, 06:03 UTC",
};
export const CANNOT = SCAN.noMarket + SCAN.fee + SCAN.thin;
const PRICED = SCAN.total - SCAN.unchecked;

const COLS = 51, GAP = 30, X0 = (1920 - (COLS - 1) * GAP) / 2, Y0 = 470;
/** One dot per coin in the wallet (867). Order: sellable, cannot, left alone, not checked. */
const Dots: React.FC<{ show: number; priced: number; sell: number; cannot: number; loose: number }> = ({ show, priced, sell, cannot, loose }) => {
  const { f } = useCue("problem");
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0 }}>
      {Array.from({ length: SCAN.total }).map((_, i) => {
        const col = i % COLS, row = Math.floor(i / COLS);
        const a = ease(f, show + (i / SCAN.total) * 40, 8);
        if (a <= 0) return null;
        const inPriced = i < PRICED, isSell = i < SCAN.sell, isCannot = i >= SCAN.sell && i < SCAN.sell + CANNOT;
        const pp = ease(f, priced + (i / PRICED) * 14, 8), ps = ease(f, sell + i * 2, 8), pc = ease(f, cannot + ((i - SCAN.sell) / CANNOT) * 26, 6);
        let fill = C.dust, op = 0.5, r = 6;
        if (pp > 0) op = inPriced ? 0.5 + 0.45 * pp : 0.5 - 0.32 * pp;
        if (isSell && ps > 0) { fill = C.lime; op = 1; r = 6 + 3 * ps; }
        if (isCannot && pc > 0) { op = 0.95 - 0.6 * pc; r = 6 - 2.5 * pc; }
        const k = Math.sin(i * 12.9898) * 43758.5453, n = k - Math.floor(k);
        const dx = loose > 0 ? Math.sin(f / 30 + i) * 22 * loose + (n - 0.5) * 120 * loose : 0;
        const dy = loose > 0 ? (n * 260 + Math.cos(f / 26 + i * 2) * 14) * loose : 0;
        return <circle key={i} cx={X0 + col * GAP + dx} cy={Y0 + row * GAP + dy} r={r} fill={fill} opacity={a * op} />;
      })}
    </svg>
  );
};

/** The problem, with one real scan: a public wallet, 867 coins (GET /api/dust, 15 Dec 2026 06:03 UTC). */
export const Problem: React.FC = () => {
  const { rel, f } = useCue("problem");
  const s2 = rel("This") - 6, s3 = rel("Eight") - 6, s6 = rel("Too") - 6;
  const tPriced = rel("Dust") - 4, tSell = rel("Twelve") - 2, tCannot = rel("Two") - 2;
  const head = f < tPriced ? 0 : f < tSell - 8 ? 1 : f < tCannot - 8 ? 2 : 3;
  const big: React.CSSProperties = { fontFamily: mono, fontSize: 150, letterSpacing: "-0.04em", lineHeight: 1 };
  return (
    <>
      <Shot from={0} to={s2} mode="ink">
        <Specks n={70} seed={3} appear={0} every={1.4} fall area={{ x: 160, y: 560, w: 1600, h: 400 }} />
        <Line text="Use crypto for a while, and your wallet fills with leftovers." at={rel("Use")} times={[8, 16, 30, 36, 38, 56, 62, 68, 77, 87, 93]} mode="ink" y={300} size={62} width={1300} />
      </Shot>
      <Shot from={s2} to={s3} mode="bone">
        <Line text="A real, public Solana wallet." at={rel("This")} times={[rel("a", 1), rel("real,"), rel("public"), rel("Solana"), rel("wallet.", 1)]} mode="bone" y={400} size={78} serif />
        <div style={{ position: "absolute", left: 0, right: 0, top: 560, textAlign: "center", fontFamily: mono, fontSize: 34, color: C.boneInk, opacity: ease(f, rel("public") - 4) }}>{SCAN.short}</div>
        <MetaAt mode="bone" y={640} center at={rel("Solana")}>scanned through DustStock's own API · {SCAN.when} · reads only</MetaAt>
      </Shot>
      <Shot from={s3} to={s6} mode="ink">
        <div style={{ position: "absolute", left: 195, top: 130, display: "flex", alignItems: "baseline", gap: 30 }}>
          {head === 0 ? <><Count to={SCAN.total} at={s3 + 2} dur={24} fmt={(n) => String(Math.round(n))} style={big} /><span style={{ fontFamily: sans, fontSize: 54, letterSpacing: "-0.025em" }}>different coins</span></> : null}
          {head === 1 ? <><span style={big}>{PRICED - 3}</span><span style={{ fontFamily: sans, fontSize: 54, letterSpacing: "-0.025em" }}>priced by DustStock</span></> : null}
          {head === 2 ? <><Count to={SCAN.sell} at={tSell - 6} dur={12} fmt={(n) => String(Math.round(n))} style={{ ...big, color: C.lime }} /><span style={{ fontFamily: sans, fontSize: 54, letterSpacing: "-0.025em" }}>can be sold{f >= rel("for", 1) - 4 ? <>, for <span style={{ fontFamily: mono, color: C.lime }}>{usd(SCAN.sellUsd)}</span></> : null}</span></> : null}
          {head === 3 ? <><Count to={CANNOT} at={tCannot - 10} dur={20} fmt={(n) => String(Math.max(SCAN.sell, Math.round(n)))} style={big} /><span style={{ fontFamily: sans, fontSize: 54, letterSpacing: "-0.025em" }}>cannot, or are worth less than the fee</span></> : null}
        </div>
        <MetaAt mode="ink" x={200} y={320} at={s3 + 10}>
          {head < 3 ? <>Public wallet {SCAN.short} · every dot is one coin it holds · {SCAN.when} · Powered by CoinGecko API</> : <>{SCAN.noMarket} no active market · {SCAN.fee} worth less than the fee · {SCAN.thin} almost nobody trading · Powered by CoinGecko API</>}
        </MetaAt>
        <Dots show={s3} priced={tPriced} sell={tSell} cannot={tCannot} loose={0} />
        <MetaAt mode="ink" x={200} y={1000} at={tPriced + 10}>{SCAN.core} left alone (larger holdings, dollars, stocks) · {SCAN.unchecked} beyond the first 300, not checked</MetaAt>
      </Shot>
      <Shot from={s6} mode="ink">
        <Line text="Too small, and too fiddly, to sort by hand." at={rel("Too")} times={[rel("Too"), rel("small,"), rel("and", 3), rel("too", 1), rel("fiddly,"), rel("to"), rel("sort"), rel("by"), rel("hand.")]} mode="ink" y={250} size={62} />
        <Dots show={-100} priced={-100} sell={-100} cannot={-100} loose={ease(f, s6, 50)} />
      </Shot>
    </>
  );
};
