import React from "react";
import demo from "../../data/demo.json";
import scan from "../../data/scan-summary.json";
import stocks from "../../data/stocks.json";
import { C, display, mono, sans } from "../theme";
import { Attribution, BrandAbove, Count, LOGO, Line, MetaAt, Shot, TickBox, ease, springAt, usd } from "../ui/kit";
import { useCue } from "./common";

const BONK = (demo as any).tokens.find((t: any) => t.symbol === "Bonk");
const TOK = (demo as any).tokens as { mint: string; symbol: string; name: string }[];
const TZU = (scan as any).thin[0] as { symbol: string; name: string; valueUsd: number; liquidityUsd: number; statusReason: string };
const NVDA = (stocks as any).assets.find((a: any) => a.symbol === "NVDAx");
const shortMint = (m: string) => `${m.slice(0, 8)}...${m.slice(-6)}`;
const compact = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1e3)}K`);
const WHEN = "CoinGecko, 15 Dec 2026, 06:04 UTC";

const Endpoint: React.FC<{ at: number; path: string; y?: number }> = ({ at, path, y = 150 }) => {
  const { f } = useCue("coingecko");
  const n = Math.round(ease(f, at, 22) * path.length);
  return <div style={{ position: "absolute", left: 200, top: y, fontFamily: mono, fontSize: 30, color: C.mute }}><span style={{ color: C.dust }}>GET</span> {path.slice(0, n)}</div>;
};
const Out: React.FC<{ at: number; label: string; value: string; y: number; lime?: boolean }> = ({ at, label, value, y, lime }) => {
  const { f } = useCue("coingecko");
  const p = springAt(f, at, 16, 150);
  return (
    <div style={{ position: "absolute", left: 200, top: y, width: 1520, display: "flex", alignItems: "baseline", justifyContent: "space-between", borderTop: `1px solid ${C.line}`, paddingTop: 22, opacity: Math.min(1, p * 1.5), transform: `translateY(${(1 - p) * 14}px)` }}>
      <span style={{ fontFamily: sans, fontSize: 40, letterSpacing: "-0.02em" }}>{label}</span>
      <span style={{ fontFamily: mono, fontSize: 52, color: lime ? C.lime : C.bone }}>{value}</span>
    </div>
  );
};

/** Why CoinGecko: the four endpoints DustStock calls (src/lib/coingecko.ts), each with a real value it returned. */
export const CoinGecko: React.FC = () => {
  const { rel, f } = useCue("coingecko");
  const s2 = rel("Because") - 6, s3 = rel("Coin", 2) - 6, s4 = rel("Liquidity", 1) - 6, s5 = rel("Token") - 6, s6 = rel("And", 2) - 6, s7 = rel("One") - 6;
  const spark = NVDA.sparkline as number[];
  const lo = Math.min(...spark), hi = Math.max(...spark);
  const pts = spark.map((v, i) => `${i * 70},${120 - ((v - lo) / (hi - lo)) * 110}`).join(" ");
  return (
    <>
      <Shot from={0} to={s2} mode="bone">
        <BrandAbove src={LOGO.coingecko} h={96} y={280} at={rel("Why")} />
        <Line text="Why CoinGecko?" at={rel("Why")} times={[rel("Why"), rel("Coin")]} mode="bone" y={440} size={130} serif />
      </Shot>
      <Shot from={s2} to={s3} mode="ink">
        <Line text="A wallet cannot price a coin it has never heard of." at={rel("Because")} times={[rel("a"), rel("wallet"), rel("cannot"), rel("price"), rel("a", 1), rel("coin", 1), rel("it"), rel("has"), rel("never"), rel("heard"), rel("of.")]} mode="ink" x={200} y={250} size={62} width={1300} />
        <div style={{ position: "absolute", left: 200, top: 560, width: 1520, display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}`, padding: "34px 0", opacity: ease(f, rel("price") - 6) }}>
          <div style={{ display: "flex", alignItems: "center", gap: 26 }}>
            <div style={{ width: 70, height: 70, borderRadius: 35, background: C.dust, opacity: 0.85 }} />
            <span style={{ fontFamily: mono, fontSize: 40 }}>{shortMint(BONK.mint)}</span>
          </div>
          <span style={{ fontFamily: mono, fontSize: 52, color: C.faint }}>$ -</span>
        </div>
        <MetaAt mode="ink" x={200} y={720} at={rel("coin", 1)}>A real Solana token address. To a wallet, that is all it is.</MetaAt>
      </Shot>
      <Shot from={s3} to={s4} mode="ink">
        <Line text="CoinGecko's onchain API can." at={s3} times={[rel("Coin", 2), rel("onchain"), rel("A", 2), rel("can.")]} mode="ink" x={200} y={80} size={58} width={1500} />
        <Endpoint at={rel("can.") - 6} y={190} path="/onchain/simple/networks/solana/token_price/{addresses}" />
        <div style={{ position: "absolute", left: 200, top: 280, display: "flex", alignItems: "center", gap: 24, opacity: ease(f, rel("Give") - 4) }}>
          <div style={{ width: 56, height: 56, borderRadius: 28, background: C.dust }} />
          <span style={{ fontFamily: mono, fontSize: 34 }}>{shortMint(BONK.mint)}</span>
          <span style={{ fontFamily: sans, fontSize: 30, color: C.mute, opacity: ease(f, rel("returns")) }}>is Bonk</span>
        </div>
        <Out at={rel("price", 1) - 4} label="Price" value={"$" + BONK.priceUsd.toFixed(9)} y={400} />
        <Out at={rel("daily") - 4} label="Change in 24 hours" value={BONK.change24h.toFixed(1) + "%"} y={530} />
        <Out at={rel("liquidity") - 4} label="Liquidity in its pools" value={compact(BONK.liquidityUsd)} y={660} lime />
        <MetaAt mode="ink" x={200} y={820} at={rel("price", 1)}>One call prices every coin in the wallet, by address · {WHEN}</MetaAt>
        <Attribution mode="ink" x={200} y={1000} />
      </Shot>
      <Shot from={s4} to={s5} mode="ink">
        <Line text="Liquidity is what matters." at={rel("Liquidity", 1)} times={[rel("Liquidity", 1), rel("is"), rel("what"), rel("matters.")]} mode="ink" x={200} y={96} size={54} width={1400} />
        <div style={{ position: "absolute", left: 200, top: 250, opacity: ease(f, rel("This") - 4) }}>
          <div style={{ fontFamily: mono, fontSize: 26, color: C.dust }}>{TZU.symbol} · {TZU.name.replace(" " + TZU.symbol, "")} · held by the public wallet from the opening scan</div>
          <div style={{ marginTop: 26, display: "flex", alignItems: "baseline", gap: 30 }}>
            <Count to={TZU.valueUsd} at={rel("seven") - 8} dur={30} fmt={(n) => usd(n)} style={{ fontSize: 150, letterSpacing: "-0.05em", opacity: f >= rel("nine") ? 0.4 : 1 }} />
            <span style={{ fontFamily: display, fontStyle: "italic", fontSize: 54, color: C.mute, opacity: ease(f, rel("on")) }}>on paper</span>
          </div>
        </div>
        <div style={{ position: "absolute", left: 200, top: 560, display: "flex", alignItems: "baseline", gap: 30, opacity: ease(f, rel("Its", 1) - 4) }}>
          <span style={{ fontFamily: mono, fontSize: 150, letterSpacing: "-0.05em" }}>{usd(TZU.liquidityUsd)}</span>
          <span style={{ fontFamily: sans, fontSize: 54, letterSpacing: "-0.025em" }}>in its pools</span>
        </div>
        <div style={{ position: "absolute", left: 200, top: 790, display: "flex", alignItems: "center", gap: 20, opacity: ease(f, rel("cents.") + 4) }}>
          <TickBox at={99999} mode="ink" size={36} />
          <span style={{ fontFamily: sans, fontSize: 30, color: C.bone }}>Left unticked: "{TZU.statusReason}"</span>
        </div>
        <MetaAt mode="ink" x={200} y={1000} at={rel("This")}>DustStock scan, 15 Dec 2026, 06:03 UTC · price and liquidity: Powered by CoinGecko API</MetaAt>
      </Shot>
      <Shot from={s5} to={s6} mode="ink">
        <MetaAt mode="ink" x={200} y={96} at={s5}>CoinGecko onchain API · token metadata</MetaAt>
        <Endpoint at={s5 + 2} path="/onchain/networks/solana/tokens/multi/{addresses}" />
        {TOK.map((t, i) => {
          const at = rel("gives") - 6 + i * 6;
          const p = ease(f, at, 10);
          return (
            <div key={t.mint} style={{ position: "absolute", left: 200, top: 280 + i * 112, width: 1520, height: 112, borderTop: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 26, opacity: ease(f, s5 + 6 + i * 3) }}>
              <div style={{ width: 54, height: 54, borderRadius: 27, background: C.dust }} />
              <span style={{ fontFamily: mono, fontSize: 30, color: C.faint, opacity: 1 - p * 0.45 }}>{shortMint(t.mint)}</span>
              <span style={{ marginLeft: "auto", fontFamily: sans, fontSize: 40, letterSpacing: "-0.02em", opacity: p, transform: `translateX(${(1 - p) * 24}px)` }}>{t.name} <span style={{ fontFamily: mono, fontSize: 26, color: C.mute }}>{t.symbol}</span></span>
            </div>
          );
        })}
        <MetaAt mode="ink" x={200} y={870} at={rel("name.")}>The five coins of the demo wallet · names from {WHEN}</MetaAt>
        <Attribution mode="ink" x={200} y={1000} />
      </Shot>
      <Shot from={s6} to={s7} mode="ink">
        <MetaAt mode="ink" x={200} y={96} at={s6}>CoinGecko API · real world assets, and coin markets</MetaAt>
        <Endpoint at={s6 + 2} path="/rwas/markets?ids=..." />
        <Out at={rel("stocks,") - 4} label="NVDAx, the token, on Solana" value={usd(NVDA.priceUsd)} y={280} />
        <Out at={rel("reference") - 6} label="NVDA, CoinGecko's reference price" value={usd(NVDA.referencePriceUsd)} y={410} />
        <Out at={rel("real", 1) - 4} label="The gap you see before you buy" value={`${NVDA.premiumPct >= 0 ? "+" : ""}${NVDA.premiumPct.toFixed(2)}%`} y={540} lime />
        <div style={{ position: "absolute", left: 200, top: 720, opacity: ease(f, rel("share.") + 2) }}>
          <div style={{ fontFamily: mono, fontSize: 24, color: C.mute }}><span style={{ color: C.dust }}>GET</span> /coins/markets?sparkline=true · NVDAx, past 7 days</div>
          <svg width={440} height={130} style={{ marginTop: 18, overflow: "visible" }}><polyline points={pts} fill="none" stroke={C.bone} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={900} strokeDashoffset={900 * (1 - ease(f, rel("share.") + 4, 22))} /></svg>
        </div>
        <MetaAt mode="ink" x={760} y={800} at={rel("share.") + 6}>{WHEN}</MetaAt>
        <Attribution mode="ink" x={200} y={1000} />
      </Shot>
      <Shot from={s7} mode="bone">
        <Line text="A number is live CoinGecko data, or it is not shown." at={rel("a", 3)} times={[rel("a", 3), rel("number"), rel("is", 2), rel("live"), rel("Coin", 5), rel("data,"), rel("or"), rel("it", 3), rel("is", 3), rel("not"), rel("shown.")]} mode="bone" y={330} size={84} width={1500} serif />
        <div style={{ position: "absolute", left: 0, right: 0, top: 640, textAlign: "center", fontFamily: mono, fontSize: 120, color: C.boneInk, opacity: ease(f, rel("not") - 2) }}>-</div>
        <MetaAt mode="bone" y={800} center at={rel("shown.")}>No sample, fallback or hardcoded prices anywhere in the app.</MetaAt>
        <Attribution mode="bone" y={1000} center />
      </Shot>
    </>
  );
};
