import React from "react";
import { AbsoluteFill } from "remotion";
import { C, display, mono, sans } from "./theme";
import { Brand, LOGO, LogoMark, Specks, Wordmark } from "./ui/kit";

/** Thumbnail: the mark, the promise, the address. No prices (a thumbnail outlives them). */
export const Poster: React.FC = () => (
  <AbsoluteFill style={{ background: C.ink, color: C.bone, fontFamily: sans }}>
    <Specks n={40} seed={5} area={{ x: 1240, y: 90, w: 600, h: 330 }} maxR={11} appear={-100} />
    <div style={{ position: "absolute", left: 1290, top: 440 }}><LogoMark h={470} /></div>
    <div style={{ position: "absolute", left: 120, top: 120 }}><Wordmark size={92} /></div>
    <div style={{ position: "absolute", left: 120, top: 330, width: 1150, fontFamily: display, fontSize: 124, lineHeight: 1.03, letterSpacing: "-0.03em" }}>
      Turn <span style={{ fontStyle: "italic", color: C.dust }}>forgotten coins</span> into <span style={{ fontStyle: "italic", color: C.lime }}>stocks and gold.</span>
    </div>
    <div style={{ position: "absolute", left: 120, top: 880, fontFamily: mono, fontSize: 36, color: C.lime }}>duststock.mrnetwork.tech</div>
    <div style={{ position: "absolute", left: 120, top: 950, fontSize: 26, color: C.mute }}>On <Brand src={LOGO.solanaWhite} h={22} style={{ margin: "-4px 6px 0" }} /> · <Brand src={LOGO.coingeckoMark} h={38} style={{ margin: "-4px 10px 0 6px" }} />Powered by <span style={{ color: C.bone, fontWeight: 600 }}>CoinGecko API</span></div>
  </AbsoluteFill>
);
