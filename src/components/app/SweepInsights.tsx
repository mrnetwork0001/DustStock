"use client";

import { Fragment } from "react";
import { CoinGeckoAttribution } from "../Attribution";
import { formatPct, formatUsd } from "../format";
import {
  combineWhatIf,
  walletHealthSummary,
  type HealthGroup,
  type WhatIfPart,
} from "../sweep-insights";
import { AnimatedNumber } from "./AnimatedNumber";
import "./sweep-insights.css";

const wholeNumber = (n: number) => Math.round(n).toLocaleString("en-US");

/* ------------------------------------------------------------------ */
/* Wallet health                                                       */
/* ------------------------------------------------------------------ */

export interface WalletHealthProps {
  /** Every coin found in the wallet */
  total: number;
  /** Small leftovers that can be converted */
  sweepable: number;
  /** Combined value of the sweepable coins; null when prices are unavailable */
  sweepableUsd: number | null;
  /** Coins with no working market */
  dead: number;
  /** Larger holdings that are left alone */
  core: number;
  className?: string;
}

/**
 * One-glance summary of a scanned wallet: a plain sentence built from the real counts, plus a
 * thin proportional strip of the same three groups. The sentence is the text equivalent of the
 * strip, so the strip itself is hidden from screen readers.
 */
export function WalletHealth({
  total,
  sweepable,
  sweepableUsd,
  dead,
  core,
  className = "",
}: WalletHealthProps) {
  const summary = walletHealthSummary({ total, sweepable, sweepableUsd, dead, core }, formatUsd);
  const { clauses } = summary;

  if (summary.total === 0) {
    return <p className={`text-sm leading-relaxed text-mute ${className}`}>{summary.lead}</p>;
  }

  return (
    <div className={`si-health ${className}`}>
      <p className="text-sm leading-relaxed text-mute">
        <AnimatedNumber
          value={summary.total}
          format={wholeNumber}
          className="num font-medium text-bone"
        />{" "}
        {summary.lead}{" "}
        {clauses.map((c, i) => (
          <Fragment key={c.group}>
            {i > 0 && (i === clauses.length - 1 ? " and " : ", ")}
            <span className="si-clause">
              <span aria-hidden="true" className="si-swatch" data-group={c.group} />
              {c.showCount && (
                <>
                  <AnimatedNumber
                    value={c.count}
                    format={wholeNumber}
                    className="num font-medium text-bone"
                  />{" "}
                </>
              )}
            </span>
            {c.text}
            {c.amount && (
              <>
                {" "}
                (<span className="num text-dust">{c.amount}</span>)
              </>
            )}
          </Fragment>
        ))}
        {clauses.length > 0 && "."}
        {summary.tail && <> {summary.tail}</>}
      </p>

      {clauses.length > 0 && (
        <div aria-hidden="true" className="si-strip">
          {clauses.map((c, i) => (
            <span
              key={c.group}
              className="si-seg"
              data-group={c.group}
              style={{ flexGrow: c.count, animationDelay: `${120 + i * 110}ms` }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export type { HealthGroup };

/* ------------------------------------------------------------------ */
/* Past-move "what if"                                                 */
/* ------------------------------------------------------------------ */

export interface SevenDayWhatIfProps {
  /**
   * One holding, or two when the sweep is split. `valueUsd` is the dollar part going into that
   * holding; `sparkline` is `StockMarketItem.sparkline` passed through untouched.
   */
  parts: { name: string; valueUsd: number | null; sparkline: number[] | null }[];
  /** Show "Powered by CoinGecko API" under the line. Turn off only if it is already right there. */
  showAttribution?: boolean;
  className?: string;
}

function holdingNames(parts: WhatIfPart[]): string {
  if (parts.length === 1) return parts[0].name;
  if (parts.length === 2) return `${parts[0].name} and ${parts[1].name}`;
  return `${parts
    .slice(0, -1)
    .map((p) => p.name)
    .join(", ")} and ${parts[parts.length - 1].name}`;
}

/**
 * "If this had been in X for the past 6 days, $A would be about $B today (+C%)."
 * Uses only the price history already on the page. Renders nothing when any part lacks the data
 * to back the sentence up. Losses are shown exactly like gains.
 */
export function SevenDayWhatIf({
  parts,
  showAttribution = true,
  className = "",
}: SevenDayWhatIfProps) {
  const result = combineWhatIf(parts);
  if (!result) return null;

  const then = formatUsd(result.thenUsd);
  const now = formatUsd(result.nowUsd);
  const pct = formatPct(result.pct, 1);
  // Colour follows what the reader sees: a move that rounds to 0.0% is neither up nor down.
  const shownPct = Number(result.pct.toFixed(1));
  const tone = shownPct > 0 ? "up" : shownPct < 0 ? "down" : "flat";
  const toneClass = tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-mute";
  const days = `${result.spanDays} days`;
  const split = parts.length > 1;

  return (
    <div className={`si-whatif ${className}`} data-tone={tone}>
      <p className="text-sm leading-relaxed text-mute">
        If this had been {split ? "split between" : "in"}{" "}
        <span className="text-bone">{holdingNames(parts)}</span> for the past {days},{" "}
        <span className="num text-bone">{then}</span> would {then === now ? "still be" : "be"} about{" "}
        <span className="num font-medium text-bone">{now}</span> today (
        <span className={`num ${toneClass}`}>{pct}</span>).
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-mute">
        Based on {split ? "each token's" : "the token's"} own price over the past {days}, before
        swap costs. Past moves do not predict future ones.
        {showAttribution && (
          <>
            {" "}
            <CoinGeckoAttribution className="whitespace-nowrap" />
          </>
        )}
      </p>
    </div>
  );
}
