import React from "react";
import { OffthreadVideo, Sequence, staticFile } from "remotion";
import demo from "../../data/demo.json";
import { C, display, mono, sans } from "../theme";
import { Browser, Crop, Phone, markOf, rectOf } from "../ui/Footage";
import { Attribution, Brand, LOGO, Line, LogoMark, MetaAt, Shot, Specks, TickBox, Wordmark, ease, springAt } from "../ui/kit";
import { DEMO, REC, useCue } from "./common";

const TOK = (demo as any).tokens as { symbol: string; name: string }[];
const BX = { width: 1440, left: 240, top: 186 };
const Cap: React.FC<{ at: number; children: React.ReactNode }> = ({ at, children }) => <MetaAt mode="ink" x={240} y={130} at={at}>{children}</MetaAt>;
const R = (name: string, k: string) => rectOf(name, k)!;

/** The product, on the live site with its demo wallet: scan and the one-line summary. */
export const Scan: React.FC = () => {
  const { rel, f } = useCue("scan");
  const s2 = rel("Connect") - 6;
  const press = markOf("demo", "demo.press");
  const at = rel("try") - 4;                       // the demo button is pressed as "try" is spoken
  return (
    <>
      <Shot from={0} to={s2} mode="ink">
        <div style={{ position: "absolute", left: 0, right: 0, top: 400, display: "flex", alignItems: "center", justifyContent: "center", gap: 44 }}>
          <LogoMark h={190} at={2} />
          <div style={{ opacity: ease(f, rel("Dust") - 4, 14), transform: `translateX(${(1 - ease(f, rel("Dust") - 4, 14)) * 30}px)` }}><Wordmark size={170} /></div>
        </div>
      </Shot>
      <Shot from={s2} mode="ink">
        {f < rel("One") - 8
          ? <Line text="Try the demo wallet: real coins, live prices, pretend balances." at={rel("or")} times={[rel("try"), rel("the"), rel("demo"), rel("wallet", 1), rel("real"), rel("coins,"), rel("live"), rel("prices,"), rel("pretend"), rel("balances.")]} mode="ink" x={240} y={56} size={46} width={1440} />
          : <Line text="One line tells you where you stand." at={rel("One")} times={[rel("One"), rel("line"), rel("tells"), rel("you"), rel("where"), rel("you", 1), rel("stand.")]} mode="ink" x={240} y={56} size={50} width={1440} />}
        <Cap at={s2 + 6}>{REC} · {DEMO} · Powered by CoinGecko API</Cap>
        <Browser {...BX} name="demo" url="duststock.vercel.app" enter={s2} at={at} from={press} rate={1.15} cams={[{ f: rel("One") - 14, z: 1 }, { f: rel("One") + 14, rect: { x: 120, y: R("demo", "summary").y - 110, w: 1000, h: 300 }, z: 1.6 }]} />
      </Shot>
    </>
  );
};

/** Tick coins, choose a holding, split between two, read the live quote. */
export const Choose: React.FC = () => {
  const { rel, f } = useCue("choose");
  const s2 = rel("Choose") - 6, s3 = rel("Or", 1) - 6, s4 = rel("A") - 6;
  const rate = 1.7;
  const gld = markOf("pick", "pick.gld"), spy = markOf("pick", "pick.spy");
  const pickAt = rel("gold.") - 4 - (gld - spy) / rate;   // the last press (gold) lands on "gold"
  return (
    <>
      <Shot from={0} to={s2} mode="ink">
        <Line text="Tick the coins you want to clear." at={rel("Tick")} times={[rel("Tick"), rel("the"), rel("coins"), rel("you"), rel("want"), rel("to"), rel("clear.")]} mode="ink" x={240} y={56} size={50} width={1440} />
        <Cap at={0}>{REC} · {DEMO}</Cap>
        <Browser {...BX} name="pick" url="duststock.vercel.app" enter={-100} at={rel("Tick") + 6} from={markOf("pick", "pick.untick") - 22} rate={1.5} stopAt={markOf("pick", "pick.spy") - 30} cams={[{ f: 0, rect: { ...R("pick", "coins"), x: 136, w: 900 }, z: 1.35 }]} />
      </Shot>
      <Shot from={s2} to={s3} mode="ink">
        <Line text="Choose what they become." at={rel("Choose")} times={[rel("Choose"), rel("what"), rel("they"), rel("become:")]} mode="ink" x={240} y={56} size={50} width={1440} />
        <Cap at={0}>{REC} · {DEMO} · Powered by CoinGecko API</Cap>
        <Browser {...BX} name="pick" url="duststock.vercel.app" enter={-100} at={pickAt} from={spy} rate={rate} stopAt={markOf("pick", "pick.gld") + 24} cams={[{ f: 0, rect: { ...R("pick", "targets"), y: R("pick", "targets").y - 60, h: 380 }, z: 1.75 }]} />
      </Shot>
      <Shot from={s3} to={s4} mode="ink">
        <Line text="Or split them between two." at={rel("Or", 1)} times={[rel("Or", 1), rel("split"), rel("them"), rel("between"), rel("two.")]} mode="ink" x={240} y={56} size={50} width={1440} />
        <Cap at={0}>{REC} · {DEMO}</Cap>
        <Browser {...BX} name="split" url="duststock.vercel.app" enter={-100} at={rel("split") - 8} from={markOf("split", "split.on") + 8} rate={1.6} stopAt={markOf("split", "split.ratio") + 60} cams={[{ f: 0, rect: { x: 940, y: 200, w: 500, h: 420 }, z: 1.7 }]} />
      </Shot>
      <Shot from={s4} mode="ink">
        <Line text="A live quote shows what you would get, before you approve anything." at={rel("A")} times={[rel("A"), rel("live"), rel("quote"), rel("shows"), rel("what", 1), rel("you", 1), rel("would"), rel("get,"), rel("before"), rel("you", 2), rel("approve"), rel("anything.")]} mode="ink" x={240} y={56} size={46} width={1440} />
        <Cap at={0}>{REC} · {DEMO} · Powered by CoinGecko API</Cap>
        <Browser {...BX} name="split" url="duststock.vercel.app" enter={-100} at={0} from={markOf("split", "split.preview") + 10} cams={[{ f: 0, rect: { x: 940, y: 150, w: 500, h: 480 }, z: 1.6 }]} />
      </Shot>
    </>
  );
};

/** The sweep: one approval per coin (illustration), then the receipt (demo preview, recorded). */
export const Sweep: React.FC = () => {
  const { rel, f, dur } = useCue("sweep");
  const s2 = rel("Each") - 6, s3 = rel("When") - 6;
  const card = R("receipt", "card");
  const shown = markOf("receipt", "receipt.shown") + 40;
  const reveal = ease(f, s3 + 4, 40);
  const step = (rel("wallet,") + 10 - (rel("one") - 4)) / TOK.length;
  const once = ease(f, rel("all") - 4, 12);
  return (
    <>
      <Shot from={0} to={s2} mode="bone">
        <Line text="Then sweep." at={rel("Then")} times={[rel("Then"), rel("sweep.")]} mode="bone" y={440} size={130} serif />
      </Shot>
      <Shot from={s2} to={s3} mode="ink">
        <Line text="One coin, one trade. Approve each one, or all at once." at={rel("Each")} times={[rel("Each"), rel("coin"), rel("one"), rel("trade"), rel("Approve"), rel("them"), rel("one", 1), rel("or"), rel("all"), rel("at"), rel("once.")]} accent={{ "once.": C.lime }} mode="ink" x={200} y={96} size={54} width={1500} />
        {TOK.map((t, i) => {
          const at = rel("one") - 4 + i * step;
          const p = springAt(f, at, 16, 130);
          return (
            <div key={t.symbol} style={{ position: "absolute", left: 200, top: 270 + i * 124, width: 1520, height: 124, borderTop: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 28 }}>
              <div style={{ width: 64, height: 64, borderRadius: 32, background: C.dust, opacity: Math.min(1, p * 1.5), transform: `translateX(${(1 - p) * -160}px)` }} />
              <span style={{ fontFamily: sans, fontSize: 36, width: 420, opacity: Math.min(1, p * 1.5) }}>{t.name}</span>
              <span style={{ fontFamily: mono, fontSize: 24, color: C.mute, opacity: ease(f, at + 6) }}>trade {i + 1} of {TOK.length} · through Jupiter</span>
              <span style={{ marginLeft: "auto", fontFamily: sans, fontSize: 28, color: C.mute, opacity: ease(f, at + 8) }}>you approve</span>
              <TickBox at={at + 16} mode="ink" size={44} />
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 200, top: 270 + TOK.length * 124 + 26, width: 1520, textAlign: "right", fontFamily: sans, fontSize: 30, color: C.lime, opacity: once, transform: `translateY(${(1 - once) * 10}px)` }}>or one approval for all {TOK.length}</div>
        <MetaAt mode="ink" x={200} y={1000} at={s2 + 10}>Illustration of the steps, with the demo wallet's five coins. No trade is shown here.</MetaAt>
      </Shot>
      <Shot from={s3} mode="ink">
        <Line text={f < rel("This") - 6 ? "When it is done, you get a receipt to share." : "This one is real: a sweep on Solana mainnet."} at={0} times={f < rel("This") - 6 ? [rel("When"), rel("it"), rel("is", 1), rel("done,"), rel("you"), rel("get"), rel("a"), rel("receipt"), rel("to"), rel("share.")] : [rel("This"), rel("one", 3), rel("is", 2), rel("real:"), rel("a", 1), rel("sweep", 1), rel("on"), rel("Solana"), rel("mainnet,")]} mode="ink" x={210} y={64} size={50} width={1500} accent={{ "real:": C.lime }} />
        <div style={{ position: "absolute", left: 210, top: 176, width: 1500, height: 735, borderRadius: 24, overflow: "hidden", border: `1px solid ${C.line}`, opacity: ease(f, s3 + 4, 14) }}>
          <Sequence from={s3} layout="none">
            <OffthreadVideo src={staticFile("footage/real_sweep.mp4")} startFrom={32} playbackRate={Math.min(1.5, Math.max(0.7, 196 / Math.max(1, dur - s3 - 2)))} muted style={{ width: 1500, height: 735, objectFit: "cover" }} />
          </Sequence>
        </div>
        <MetaAt mode="ink" x={210} y={940} at={s3 + 10}>Real trade on Solana mainnet · 15 Dec 2026, 07:21 UTC · Bonk into NVIDIA xStock · approved in Solflare</MetaAt>
        <MetaAt mode="ink" x={210} y={978} at={s3 + 16}>Transaction 2pjkjxHQ2a2ipNDnn5Q8XKTzYTWSXm9ApwdABWpGf4Go73qgz4CGC6RRGHR3ovZrWFTtHtB4UQz5P5bbUEipD9Mi · Powered by CoinGecko API</MetaAt>
      </Shot>
    </>
  );
};

/** The market card (price against CoinGecko's reference, liquidity), then the phone layout. */
export const Market: React.FC = () => {
  const { rel, f } = useCue("market");
  const s4 = rel("And") - 6;
  const nv = { x: 583, y: 213, w: 433, h: 322 };
  return (
    <>
      <Shot from={0} to={s4} mode="ink">
        {f < rel("Its") - 6 ? <Line text="The market explains each stock in plain words." at={rel("The")} times={[rel("The"), rel("market"), rel("explains"), rel("each"), rel("stock"), rel("in"), rel("plain"), rel("words.")]} mode="ink" x={240} y={56} size={50} width={1440} />
          : f < rel("How") - 6 ? <Line text="Its price on Solana, next to CoinGecko's reference price." at={rel("Its")} times={[rel("Its"), rel("price"), rel("on"), rel("Solana,"), rel("next"), rel("to"), rel("Gecko's"), rel("reference"), rel("price", 1)]} mode="ink" x={240} y={56} size={50} width={1440} />
          : <Line text="How much is available to trade." at={rel("How")} times={[rel("How"), rel("much"), rel("is"), rel("available"), rel("to", 1), rel("trade.")]} mode="ink" x={240} y={56} size={50} width={1440} />}
        <Cap at={0}>{REC} · Powered by CoinGecko API</Cap>
        <Browser {...BX} name="market" url="duststock.vercel.app/#market" enter={-100} at={0} from={70} cams={[{ f: rel("Its") - 16, z: 1 }, { f: rel("Its") + 10, rect: nv, z: 2.2 }, { f: rel("How") - 10, rect: nv, z: 2.2 }, { f: rel("How") + 10, rect: { x: nv.x, y: nv.y + 110, w: nv.w, h: 120 }, z: 2.9 }]} />
      </Shot>
      <Shot from={s4} mode="ink">
        <Line text="And it all works on a phone." at={rel("And")} times={[rel("And"), rel("it"), rel("all"), rel("works"), rel("on", 1), rel("a"), rel("phone.")]} mode="ink" x={200} y={420} size={62} width={760} />
        <MetaAt mode="ink" x={200} y={600} at={s4 + 8}>Live site at 390 x 844 · 15 Dec 2026</MetaAt>
        <MetaAt mode="ink" x={200} y={638} at={s4 + 12}>Demo wallet: pretend balances.</MetaAt>
        <Attribution mode="ink" x={200} y={690} />
        <Phone name="phone" height={960} left={1060} top={50} at={s4} from={markOf("phone", "phone.loaded") + 60} rate={1.4} />
      </Shot>
    </>
  );
};

/** The safety rules, in plain words. Each is in the app's code; the objects are illustrations. */
export const Safety: React.FC = () => {
  const { rel, f } = useCue("safety");
  const s2 = rel("A") - 6, s3 = rel("And") - 6;
  const row = (y: number, at: number, tick: number, text: string) => {
    const p = ease(f, at, 12);
    return <div style={{ position: "absolute", left: 360, top: y, display: "flex", alignItems: "center", gap: 36, opacity: p, transform: `translateY(${(1 - p) * 10}px)` }}><TickBox at={tick} mode="bone" size={72} color={C.ink} check={C.lime} /><span style={{ fontFamily: display, fontSize: 84, letterSpacing: "-0.02em", color: C.boneInk }}>{text}</span></div>;
  };
  const kept = 100 - 12 * ease(f, rel("lose") - 4, 30);
  const off = rel("unticked.") + 2;
  const left = ["Dollar coins", "SOL", "Staked SOL", "Stocks"], leftAt = [rel("dollar"), rel("Sol,"), rel("staked"), rel("stocks")];
  return (
    <>
      <Shot from={0} to={s2} mode="bone">
        <Line text="The rules are short." at={rel("The")} times={[rel("The"), rel("rules"), rel("are"), rel("short.")]} mode="bone" x={360} y={190} size={50} width={1200} />
        {row(340, rel("You") - 6, rel("trade.") - 2, "You approve every trade.")}
        {row(520, rel("Dust") - 6, rel("fee.") - 2, "No DustStock fee.")}
      </Shot>
      <Shot from={s2} to={s3} mode="ink">
        <Line text="A coin that would lose more than 10% of its value is left unticked." at={rel("A")} times={[rel("A"), rel("coin"), rel("that"), rel("would"), rel("lose"), rel("more"), rel("than"), rel("ten"), rel("percent"), rel("of"), rel("its"), rel("value"), rel("is"), rel("left"), rel("unticked.")]} mode="ink" x={200} y={110} size={54} width={1500} />
        <div style={{ position: "absolute", left: 200, top: 430, width: 1520, borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}`, height: 170, display: "flex", alignItems: "center", gap: 36 }}>
          <TickBox at={-100} off={off} mode="ink" size={64} />
          <div style={{ width: 84, height: 84, borderRadius: 42, background: C.dust, opacity: f >= off ? 0.45 : 1 }} />
          <span style={{ fontFamily: sans, fontSize: 40, color: f >= off ? C.mute : C.bone }}>A leftover coin</span>
          <span style={{ marginLeft: "auto", fontFamily: sans, fontSize: 30, color: C.mute }}>the quote would keep</span>
          <span style={{ fontFamily: mono, fontSize: 84, width: 230, textAlign: "right", color: kept < 90 ? C.down : C.bone }}>{kept.toFixed(0)}%</span>
        </div>
        <MetaAt mode="ink" x={200} y={640} at={rel("value")}>Below 90% of its CoinGecko value, the coin is unticked. You can tick it again by hand.</MetaAt>
        <MetaAt mode="ink" x={200} y={1000} at={s2 + 10}>Illustration of the rule in the app's code (MIN_VALUE_KEPT = 0.9).</MetaAt>
      </Shot>
      <Shot from={s3} mode="bone">
        <Line text="Always left alone. Never swept." at={s3} times={[s3 + 2, s3 + 6, s3 + 10, rel("never"), rel("swept.")]} mode="bone" x={240} y={230} size={96} width={1440} serif />
        {left.map((t, i) => {
          const p = springAt(f, leftAt[i] - 4, 15, 150);
          return <div key={t} style={{ position: "absolute", left: 240 + i * 365, top: 520, width: 335, height: 200, borderRadius: 28, boxShadow: `inset 0 0 0 2px ${C.boneInk}`, display: "flex", flexDirection: "column", justifyContent: "center", paddingLeft: 34, opacity: Math.min(1, p * 1.5), transform: `translateY(${(1 - p) * 40}px)` }}><span style={{ fontFamily: sans, fontWeight: 600, fontSize: 40, color: C.boneInk }}>{t}</span><span style={{ fontFamily: mono, fontSize: 20, color: C.boneMute, marginTop: 10 }}>left alone</span></div>;
        })}
        <MetaAt mode="bone" x={240} y={770} at={rel("stocks")}>USDC, USDT, PYUSD, USDS · SOL · JitoSOL, mSOL, bSOL, JupSOL, INF · any tokenized stock · any coin worth more than $25</MetaAt>
      </Shot>
    </>
  );
};

/** Close: the dust settles into one solid block, then the mark. */
export const Close: React.FC = () => {
  const { rel, f } = useCue("close");
  const s2 = rel("Turn") - 8;
  const block = { x: 860, y: 380, w: 200, h: 320 };
  return (
    <>
      <Shot from={0} to={s2} mode="ink">
        <Specks n={96} seed={7} gather={ease(f, 0, s2 - 8)} block={block} solid={ease(f, s2 - 9, 6)} maxR={10} />
      </Shot>
      <Shot from={s2} mode="ink">
        <div style={{ position: "absolute", left: 0, right: 0, top: 200, display: "flex", alignItems: "center", justifyContent: "center", gap: 36 }}>
          <LogoMark h={150} at={s2 - 40} />
          <Wordmark size={136} />
        </div>
        <Line text="Turn forgotten coins into something you want to own." at={rel("Turn")} times={[rel("Turn"), rel("forgotten"), rel("coins"), rel("into"), rel("something"), rel("you"), rel("want"), rel("to"), rel("own.")]} mode="ink" y={440} size={54} serif accent={{ forgotten: C.dust, "coins": C.dust, "own.": C.lime }} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 640, textAlign: "center", fontFamily: mono, fontSize: 56, color: C.lime, opacity: ease(f, rel("dust", 1) - 4, 14) }}>duststock.mrnetwork.tech</div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 880, textAlign: "center", fontFamily: sans, fontSize: 26, color: C.mute, opacity: ease(f, rel("tech.") - 6, 14) }}>
          <Brand src={LOGO.coingeckoMark} h={40} style={{ marginRight: 12, marginTop: -4 }} />Powered by <span style={{ color: C.bone, fontWeight: 600 }}>CoinGecko API</span><span style={{ margin: "0 22px", color: C.faint }}>·</span>Built on <Brand src={LOGO.solanaWhite} h={22} style={{ marginLeft: 6, marginTop: -4 }} /><span style={{ margin: "0 22px", color: C.faint }}>·</span>Swaps through <span style={{ color: C.bone, fontWeight: 600 }}>Jupiter</span>
        </div>
        <MetaAt mode="ink" y={950} center at={rel("tech.")}>Long Tail: A CoinGecko API Hackathon on Solana · Consumer Apps</MetaAt>
      </Shot>
    </>
  );
};
