import React from "react";
import stocks from "../../data/stocks.json";
import { C, mono, sans } from "../theme";
import { Browser, markOf, rectOf } from "../ui/Footage";
import { Attribution, BrandAbove, Count, LOGO, Line, MetaAt, Shot, Specks, ease, springAt } from "../ui/kit";
import { REC, useCue } from "./common";

const SOL = stocks.solPriceUsd as number;
const BASE = 5000, PRIORITY_CAP = 100000; // lamports: Solana docs (fee-structure) and src/lib/jupiter.ts MAX_PRIORITY_FEE_LAMPORTS
export const FEE_SOL = (BASE + PRIORITY_CAP) / 1e9;
export const FEE_USD = FEE_SOL * SOL;

const Row: React.FC<{ at: number; l: string; r: string; strong?: boolean }> = ({ at, l, r, strong }) => {
  const { f } = useCue("solana");
  const p = ease(f, at, 12);
  return <div style={{ display: "flex", justifyContent: "space-between", padding: "17px 0", borderTop: `1px solid ${C.line}`, opacity: p, transform: `translateY(${(1 - p) * 8}px)`, fontSize: 30, color: strong ? C.bone : C.mute }}><span>{l}</span><span style={{ fontFamily: mono, color: strong ? C.bone : C.mute }}>{r}</span></div>;
};

/** Why Solana: cost (fee arithmetic), the destination (live market, Wall Street closed), sharing (the on-site Blink pages). */
export const Solana: React.FC = () => {
  const { rel, f } = useCue("solana");
  const s2 = rel("First,") - 6, s3 = rel("Second,") - 6, s4 = rel("Third,") - 6, s5 = rel("or") - 4;
  const chip = springAt(f, rel("two") - 4, 15, 120);
  return (
    <>
      <Shot from={0} to={s2} mode="bone">
        <BrandAbove src={LOGO.solanaDark} h={64} y={300} at={rel("Why")} />
        <Line text="Why Solana?" at={rel("Why")} times={[rel("Why"), rel("Solana?")]} mode="bone" y={440} size={130} serif />
      </Shot>
      <Shot from={s2} to={s3} mode="ink">
        {f < rel("A") - 6 ? <Line text="First: cost." at={s2} times={[rel("First,"), rel("cost.")]} mode="ink" x={200} y={110} size={58} width={1500} /> : null}
        <Line text="A trade costs less than a cent in network fees." at={rel("A")} times={[rel("A"), rel("trade"), rel("costs"), rel("less"), rel("than"), rel("a", 1), rel("cent"), rel("in"), rel("network"), rel("fees,")]} mode="ink" x={200} y={110} size={58} width={1500} />
        <div style={{ position: "absolute", left: 200, top: 300, width: 800 }}>
          <Row at={rel("A") + 4} l="Base fee, per signature" r="5,000 lamports" />
          <Row at={rel("costs")} l="Priority fee, capped by DustStock" r="100,000 lamports" />
          <Row at={rel("less")} l="At most, per trade" r={`${FEE_SOL.toFixed(6)} SOL`} strong />
          <Row at={rel("cent") - 4} l={`At SOL ${"$" + SOL.toFixed(2)}`} r={"$" + FEE_USD.toFixed(4)} strong />
        </div>
        <div style={{ position: "absolute", left: 1130, top: 330, width: 600 }}>
          <Count to={FEE_USD} at={rel("less") - 4} dur={26} fmt={(n) => "$" + n.toFixed(4)} style={{ fontSize: 150, letterSpacing: "-0.05em", color: C.bone }} />
          <div style={{ marginTop: 40, display: "flex", alignItems: "center", gap: 22, opacity: Math.min(1, chip * 1.5), transform: `translateX(${(1 - chip) * -60}px)` }}>
            <div style={{ width: 84, height: 84, borderRadius: 42, background: C.dust, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: mono, fontSize: 24, color: C.ink }}>$2.00</div>
            <div style={{ fontFamily: sans, fontSize: 30, color: C.bone, opacity: ease(f, rel("worth") - 4) }}>keeps <span style={{ fontFamily: mono, color: C.lime }}>{(100 - (FEE_USD / 2) * 100).toFixed(1)}%</span> after the fee</div>
          </div>
        </div>
        <MetaAt mode="ink" x={200} y={690} at={rel("network")}>Base fee: Solana docs (fee structure). Cap: DustStock's swap code. SOL price: CoinGecko, 15 Dec 2026, 06:04 UTC.</MetaAt>
        <MetaAt mode="ink" x={200} y={730} at={rel("network") + 6}>The first time you receive a token, Solana also holds a one-time account deposit of about 0.002 SOL.</MetaAt>
        <Attribution mode="ink" x={200} y={1000} />
        <Specks n={18} seed={11} area={{ x: 1130, y: 800, w: 650, h: 200 }} appear={s2} every={2} maxR={7} />
      </Shot>
      <Shot from={s3} to={s4} mode="ink">
        {f < rel("Tokenized") - 6 ? <Line text="Second: the destination." at={s3} times={[rel("Second,"), rel("the"), rel("destination.")]} mode="ink" x={240} y={56} size={50} width={1440} /> : null}
        <Line text="Stocks and gold already trade on Solana, around the clock." at={rel("Tokenized")} times={[rel("stocks"), rel("and"), rel("gold"), rel("already"), rel("trade", 1), rel("on"), rel("Solana", 1), rel("around"), rel("the", 1), rel("clock,")]} mode="ink" x={240} y={56} size={50} width={1440} />
        <MetaAt mode="ink" x={240} y={130} at={s3 + 8}>{REC} · Powered by CoinGecko API</MetaAt>
        <Browser name="market" url="duststock.vercel.app/#market" width={1440} left={240} top={186} at={s3} from={60} cams={[{ f: rel("even", 1) - 10, z: 1 }, { f: rel("Wall") + 6, rect: rectOf("market", "pill") && { ...rectOf("market", "pill")!, x: rectOf("market", "pill")!.x - 120 }, z: 2.1 }]} />
      </Shot>
      <Shot from={s4} to={s5} mode="ink">
        {f < rel("A", 3) - 6 ? <Line text="Third: sharing." at={s4} times={[rel("Third,"), rel("sharing.")]} mode="ink" x={240} y={56} size={50} width={1440} /> : null}
        <Line text="A purchase fits in one link." at={rel("A", 3)} every={5} mode="ink" x={240} y={56} size={50} width={1440} />
        <MetaAt mode="ink" x={240} y={130} at={s4 + 8}>A Solana Action (Blink) page on the live site · 15 Dec 2026 · Powered by CoinGecko API</MetaAt>
        <Browser name="blink_stock" url="duststock.vercel.app/stock/NVDAx" width={1440} left={240} top={186} at={s4} from={70} stopAt={markOf("blink_stock", "blink_stock.press") - 4} cams={[{ f: s4, rect: { x: 480, y: 105, w: 640, h: 760 }, z: 1.18 }]} />
      </Shot>
      <Shot from={s5} mode="ink">
        <Line text="Or a whole sweep." at={rel("or")} every={5} mode="ink" x={240} y={56} size={50} width={1440} />
        <MetaAt mode="ink" x={240} y={130} at={s5}>A Solana Action (Blink) page on the live site · 15 Dec 2026 · Powered by CoinGecko API</MetaAt>
        <Browser name="blink_sweep" url="duststock.vercel.app/sweep/NVDAx" width={1440} left={240} top={186} at={s5} enter={-100} from={90} stopAt={markOf("blink_sweep", "blink_sweep.press") - 4} cams={[{ f: s5, rect: { x: 480, y: 105, w: 640, h: 760 }, z: 1.18 }]} />
      </Shot>
    </>
  );
};
