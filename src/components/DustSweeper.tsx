"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import type {
  ApiError,
  DustResponse,
  ScannedDustToken,
  StockMarketItem,
  StocksResponse,
} from "@/lib/types";
import { CoinGeckoAttribution } from "./Attribution";
import { TokenLogo } from "./TokenLogo";
import { formatAmount, formatPct, formatUsd, rawToNumber } from "./format";
import { executeSwap, requestSwap, solscanTxUrl } from "./swap";
import { AnimatedNumber, type NumberMemory } from "./app/AnimatedNumber";
import { Crossfade } from "./app/Crossfade";
import {
  CheckMark,
  SandField,
  Spinner,
  StatusGlyph,
  SweepLane,
} from "./app/visuals";
import "./app/app-motion.css";

interface DustSweeperProps {
  demoMode: boolean;
  stocks: StocksResponse | null;
  /** Set when the market list failed to load and there is nothing to show */
  stocksError: string | null;
  onEnableDemo: () => void;
  onExitDemo: () => void;
  /** Told true while a real sweep is in flight, so the page can lock demo/wallet switching */
  onBusyChange?: (busy: boolean) => void;
}

type QuoteState =
  | { status: "loading" }
  | { status: "ok"; outAmount: string; at: number }
  | { status: "noroute" }
  /** Server refused: selling this much would push the price down too far */
  | { status: "impact" }
  | { status: "error"; message: string };

type StepStatus =
  | "waiting"
  | "preparing"
  | "approve"
  | "confirming"
  | "done"
  | "skipped"
  | "failed"
  | "declined"
  | "unconfirmed"
  | "notstarted";

interface SweepStep {
  mint: string;
  symbol: string;
  imageUrl: string | null;
  status: StepStatus;
  message?: string;
  signature?: string;
  /** Raw output amount from the quote the transaction was built with */
  outAmount?: string;
}

interface SweepRun {
  targetSymbol: string;
  targetDecimals: number;
  /** Wallet display scaling for the target token (1 when none/unknown) */
  targetMultiplier: number;
  steps: SweepStep[];
  finished: boolean;
  stoppedBy: "declined" | "user" | null;
}

interface DemoPreview {
  count: number;
  /** null when no live preview amount could be fetched */
  total: number | null;
  symbol: string;
}

const QUOTE_DEBOUNCE_MS = 450;
const QUOTE_CONCURRENCY = 3;

const QUOTE_MAX_AGE_MS = 45_000;
const QUOTE_RECHECK_MS = 15_000;
const RESCAN_DELAY_MS = 4_000;
/** Warn (and untick) when a coin would sell for less than this share of its CoinGecko value. */
const MIN_VALUE_KEPT = 0.9;
/** At send time the fresh quote must be at least this share of the previewed amount. */
const MIN_FRESH_VS_PREVIEW = 0.97;

/** What a quote is worth in dollars at CoinGecko's price for the target, and whether that is poor value. */
function assessQuote(
  token: ScannedDustToken,
  quote: QuoteState,
  target: StockMarketItem | null
): { outUsd: number | null; low: boolean } {
  if (quote.status !== "ok" || !target || target.priceUsd == null) {
    return { outUsd: null, low: false };
  }
  const units = rawToNumber(quote.outAmount, target.decimals);
  if (units == null) return { outUsd: null, low: false };
  // priceUsd is per displayed token, so scale to the displayed amount first.
  const outUsd = units * (target.uiAmountMultiplier ?? 1) * target.priceUsd;
  const low =
    token.priceUsd != null &&
    token.valueUsd > 0 &&
    outUsd < token.valueUsd * MIN_VALUE_KEPT;
  return { outUsd, low };
}

function quoteKey(token: ScannedDustToken, targetMint: string) {
  return `${token.mint}:${token.rawAmount}:${targetMint}`;
}

function ChangeBadge({ value }: { value: number | null }) {
  if (value == null) return <span className="text-xs text-faint">-</span>;
  return (
    <span
      className={`text-xs ${value >= 0 ? "text-up" : "text-down"}`}
    >
      {formatPct(value, 1)}
      <span className="sr-only"> in the last 24 hours</span>
    </span>
  );
}

export function DustSweeper({
  demoMode,
  stocks,
  stocksError,
  onEnableDemo,
  onExitDemo,
  onBusyChange,
}: DustSweeperProps) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const { setVisible: openWalletModal } = useWalletModal();

  const [dust, setDust] = useState<DustResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [autoDeselected, setAutoDeselected] = useState<string[]>([]);
  const [targetSymbol, setTargetSymbol] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<Record<string, QuoteState>>({});
  const [run, setRun] = useState<SweepRun | null>(null);
  const [demoPreview, setDemoPreview] = useState<DemoPreview | null>(null);
  /** Bumped on a timer and when the tab becomes visible, so stale previews get re-quoted. */
  const [tick, setTick] = useState(0);

  const walletAddress = publicKey?.toBase58() ?? null;
  const activeAddress = demoMode ? "demo" : walletAddress;
  const sweeping = run != null && !run.finished;

  // Latest values, readable from long-running async work without stale closures.
  const liveRef = useRef({ demoMode, walletAddress, activeAddress });
  liveRef.current = { demoMode, walletAddress, activeAddress };
  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;
  const dustRef = useRef(dust);
  dustRef.current = dust;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const scanId = useRef(0);
  const stopRef = useRef(false);
  /** Identifies the sweep in progress; bumping it makes any running sweep loop stop. */
  const runIdRef = useRef(0);
  /** Guards against a double click starting two sweeps. */
  const submittingRef = useRef(false);
  const inflight = useRef(new Set<string>());
  /** Quotes already auto-unticked once for poor value; a later tick is the user's own choice. */
  const lowSeen = useRef(new Set<string>());
  /** Coins confirmed sold in this session - never auto-ticked if a lagging scan still lists them. */
  const recentlySold = useRef(new Set<string>());
  const rescanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Display only: the last previewed amount shown, so the count-up runs between real values. */
  const amountMemory = useRef<NumberMemory | null>(null);

  useEffect(() => {
    onBusyChange?.(sweeping);
  }, [sweeping, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  /* ---------------------------------------------------------------- scan */

  const scan = useCallback(async () => {
    const id = ++scanId.current;
    const forAddress = activeAddress;
    if (!forAddress) {
      setDust(null);
      setSelected([]);
      setLoading(false);
      return;
    }
    // A result is only applied if it is the newest scan AND still for the wallet on screen.
    const outdated = () =>
      id !== scanId.current || liveRef.current.activeAddress !== forAddress;

    setLoading(true);
    setScanError(null);
    try {
      const qs = demoMode
        ? "demo=true"
        : `address=${encodeURIComponent(forAddress)}`;
      const res = await fetch(`/api/dust?${qs}`, { cache: "no-store" });
      const data = (await res.json()) as DustResponse | ApiError;
      if (outdated()) return;
      if (!res.ok || !("tokens" in data) || !Array.isArray(data.tokens)) {
        setScanError(
          ("error" in data && data.error) ||
            "We couldn't check this wallet right now."
        );
        return;
      }
      // Keep the user's ticks: only coins that weren't listed before are ticked automatically.
      const previous = dustRef.current;
      const knownMints = new Set(previous ? previous.tokens.map((t) => t.mint) : []);
      const previouslySelected = selectedRef.current;
      setDust(data);
      setSelected(
        data.tokens
          .filter((t) => {
            if (t.status !== "sweepable") return false;
            if (recentlySold.current.has(t.mint)) return false;
            return knownMints.has(t.mint)
              ? previouslySelected.includes(t.mint)
              : true;
          })
          .map((t) => t.mint)
      );
    } catch {
      if (outdated()) return;
      setScanError(
        "We couldn't check this wallet right now. Please try again in a moment."
      );
    } finally {
      if (id === scanId.current) setLoading(false);
    }
  }, [activeAddress, demoMode]);

  const scanRef = useRef(scan);
  scanRef.current = scan;

  useEffect(() => {
    // A different wallet (or switching demo on/off) starts from a clean slate
    // and stops any sweep that was running for the previous one.
    runIdRef.current += 1;
    submittingRef.current = false;
    if (rescanTimer.current) clearTimeout(rescanTimer.current);
    dustRef.current = null;
    selectedRef.current = [];
    inflight.current.clear();
    lowSeen.current.clear();
    recentlySold.current.clear();
    setDust(null);
    setRun(null);
    setDemoPreview(null);
    setScanError(null);
    setQuotes({});
    setAutoDeselected([]);
    void scan();
    return () => {
      runIdRef.current += 1;
      if (rescanTimer.current) clearTimeout(rescanTimer.current);
    };
  }, [scan]);

  useEffect(() => {
    const bump = () => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    };
    const timer = setInterval(bump, QUOTE_RECHECK_MS);
    document.addEventListener("visibilitychange", bump);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", bump);
    };
  }, []);

  /* ------------------------------------------------------------- derived */

  const tokens = useMemo(() => dust?.tokens ?? [], [dust]);
  const sweepable = useMemo(
    () => tokens.filter((t) => t.status === "sweepable"),
    [tokens]
  );
  const dead = useMemo(() => tokens.filter((t) => t.status === "dead"), [tokens]);
  const coreCount = useMemo(
    () => tokens.filter((t) => t.status === "core").length,
    [tokens]
  );

  const assets: StockMarketItem[] = useMemo(
    () => stocks?.assets ?? [],
    [stocks]
  );
  const target = useMemo(
    () =>
      assets.find((a) => a.symbol === targetSymbol) ??
      assets.find((a) => a.symbol === "SPYx") ??
      assets[0] ??
      null,
    [assets, targetSymbol]
  );
  const targetMint = target?.mint ?? null;

  const selectedTokens = useMemo(
    () => sweepable.filter((t) => selected.includes(t.mint)),
    [sweepable, selected]
  );
  const selectedKey = selectedTokens.map((t) => t.mint).join(",");

  const selectedValueUsd = useMemo(
    () =>
      selectedTokens.reduce(
        (sum, t) => (t.priceUsd != null ? sum + t.valueUsd : sum),
        0
      ),
    [selectedTokens]
  );
  const selectedAllPriced = selectedTokens.every((t) => t.priceUsd != null);

  function quoteFor(token: ScannedDustToken): QuoteState {
    if (!targetMint) return { status: "loading" };
    return quotes[quoteKey(token, targetMint)] ?? { status: "loading" };
  }

  const preview = useMemo(() => {
    let total = 0;
    let totalUsd = 0;
    let ok = 0;
    let pending = 0;
    let errors = 0;
    if (target) {
      for (const t of selectedTokens) {
        const q = quotes[quoteKey(t, target.mint)] ?? { status: "loading" };
        if (q.status === "ok") {
          const n = rawToNumber(q.outAmount, target.decimals);
          if (n != null) {
            total += n;
            if (target.priceUsd != null) {
              totalUsd += n * (target.uiAmountMultiplier ?? 1) * target.priceUsd;
            }
            ok += 1;
          } else {
            errors += 1;
          }
        } else if (q.status === "loading") {
          pending += 1;
        } else if (q.status === "error") {
          errors += 1;
        }
      }
    }
    return {
      /** Token units as traded (before any wallet display scaling) */
      total,
      /** What those units are worth at CoinGecko's price; null when that price is unavailable */
      totalUsd: target && target.priceUsd != null ? totalUsd : null,
      ok,
      pending,
      errors,
    };
  }, [selectedTokens, quotes, target]);

  /* ------------------------------------------------ live preview quotes */

  useEffect(() => {
    if (!targetMint || sweeping || selectedTokens.length === 0) return;
    const wanted = selectedTokens;
    const timer = setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      const need = wanted.filter((t) => {
        const key = quoteKey(t, targetMint);
        if (inflight.current.has(key)) return false;
        const q = quotesRef.current[key];
        // Missing, or a preview that has gone stale.
        return !q || (q.status === "ok" && now - q.at > QUOTE_MAX_AGE_MS);
      });
      if (need.length === 0) return;
      for (const t of need) inflight.current.add(quoteKey(t, targetMint));
      setQuotes((prev) => {
        const next = { ...prev };
        for (const t of need) {
          const key = quoteKey(t, targetMint);
          if (!next[key]) next[key] = { status: "loading" };
        }
        return next;
      });
      // In-flight requests are never cancelled: each result is stored under a key that
      // fully identifies it (token + amount + target), so a late answer is still correct.
      let cursor = 0;
      const worker = async () => {
        while (cursor < need.length) {
          const token = need[cursor++];
          const key = quoteKey(token, targetMint);
          const res = await requestSwap({
            inputMint: token.mint,
            outputMint: targetMint,
            amount: token.rawAmount,
            quoteOnly: true,
          });
          inflight.current.delete(key);
          const state: QuoteState = res.ok
            ? { status: "ok", outAmount: res.data.quote.outAmount, at: Date.now() }
            : res.code === "NO_ROUTE"
              ? { status: "noroute" }
              : res.code === "PRICE_IMPACT"
                ? { status: "impact" }
                : { status: "error", message: res.message };
          setQuotes((prev) => ({ ...prev, [key]: state }));
        }
      };
      for (let i = 0; i < Math.min(QUOTE_CONCURRENCY, need.length); i++) {
        void worker();
      }
    }, QUOTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // selectedKey stands in for selectedTokens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, targetMint, sweeping, quotes, tick]);

  // Coins that can't be traded into the chosen asset - or that would sell for much less than
  // they're worth - are unticked automatically. Poor-value coins can be ticked again by hand.
  useEffect(() => {
    if (!target || sweeping) return;
    const remove: string[] = [];
    for (const t of selectedTokens) {
      const key = quoteKey(t, target.mint);
      const q = quotes[key];
      if (!q) continue;
      if (q.status === "noroute" || q.status === "impact") {
        remove.push(t.mint);
      } else if (assessQuote(t, q, target).low && !lowSeen.current.has(key)) {
        lowSeen.current.add(key);
        remove.push(t.mint);
      }
    }
    if (remove.length === 0) return;
    setSelected((prev) => prev.filter((m) => !remove.includes(m)));
    setAutoDeselected((prev) => Array.from(new Set([...prev, ...remove])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes, selectedKey, target, sweeping]);

  // A demo preview only describes the selection it was made for.
  useEffect(() => {
    setDemoPreview(null);
  }, [selectedKey, targetMint]);

  /* ------------------------------------------------------------ actions */

  function isBlocked(token: ScannedDustToken) {
    const s = quoteFor(token).status;
    return s === "noroute" || s === "impact";
  }
  function isLow(token: ScannedDustToken) {
    return assessQuote(token, quoteFor(token), target).low;
  }

  function toggle(mint: string) {
    setSelected((prev) =>
      prev.includes(mint) ? prev.filter((m) => m !== mint) : [...prev, mint]
    );
  }

  function selectAll() {
    // "Select all" never re-adds a poor-value coin; that takes a deliberate tick on its row.
    setSelected(
      sweepable
        .filter((t) => {
          if (isBlocked(t)) return false;
          if (isLow(t)) return selected.includes(t.mint);
          return true;
        })
        .map((t) => t.mint)
    );
  }

  function chooseTarget(symbol: string) {
    if (symbol === target?.symbol) return;
    setTargetSymbol(symbol);
    // Coins unticked because of the previous choice get another chance with the new one.
    if (autoDeselected.length > 0) {
      const stillThere = new Set(sweepable.map((t) => t.mint));
      setSelected((prev) =>
        Array.from(
          new Set([...prev, ...autoDeselected.filter((m) => stillThere.has(m))])
        )
      );
      setAutoDeselected([]);
    }
  }

  function retryPreview() {
    setQuotes((prev) => {
      const next: Record<string, QuoteState> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (v.status !== "error") next[k] = v;
      }
      return next;
    });
  }

  function showDemoPreview() {
    if (!target) return;
    setDemoPreview({
      count: selectedTokens.length,
      total:
        preview.ok > 0 ? preview.total * (target.uiAmountMultiplier ?? 1) : null,
      symbol: target.symbol,
    });
  }

  async function runSweep() {
    if (demoMode) return; // the demo never sends anything
    if (!publicKey || !target || sweeping || submittingRef.current) return;

    // Only coins with a live preview are sent, so every trade can be checked against it.
    const list: { token: ScannedDustToken; previewOut: number }[] = [];
    for (const t of selectedTokens) {
      const q = quoteFor(t);
      if (q.status === "ok") list.push({ token: t, previewOut: Number(q.outAmount) });
    }
    if (list.length === 0) return;

    submittingRef.current = true;
    const myRun = ++runIdRef.current;
    const user = publicKey.toBase58();
    const sweepTarget = target;
    // False as soon as the wallet changes or disconnects, demo mode is switched on,
    // or the component resets. Checked before every step that could send something.
    const stillValid = () =>
      runIdRef.current === myRun &&
      !liveRef.current.demoMode &&
      liveRef.current.walletAddress === user;

    stopRef.current = false;
    setDemoPreview(null);
    if (rescanTimer.current) clearTimeout(rescanTimer.current);
    setRun({
      targetSymbol: sweepTarget.symbol,
      targetDecimals: sweepTarget.decimals,
      targetMultiplier: sweepTarget.uiAmountMultiplier ?? 1,
      steps: list.map(({ token: t }) => ({
        mint: t.mint,
        symbol: t.symbol,
        imageUrl: t.imageUrl,
        status: "waiting",
      })),
      finished: false,
      stoppedBy: null,
    });

    const update = (index: number, patch: Partial<SweepStep>) => {
      if (!stillValid()) return;
      setRun((r) =>
        r
          ? {
              ...r,
              steps: r.steps.map((s, j) => (j === index ? { ...s, ...patch } : s)),
            }
          : r
      );
    };
    const leaveRest = (from: number) =>
      setRun((r) =>
        r
          ? {
              ...r,
              steps: r.steps.map((s, j) =>
                j >= from
                  ? { ...s, status: "notstarted", message: "Not started - left untouched." }
                  : s
              ),
            }
          : r
      );

    let stoppedBy: SweepRun["stoppedBy"] = null;

    try {
      for (let i = 0; i < list.length; i++) {
        if (!stillValid()) return;
        if (stopRef.current) {
          leaveRest(i);
          stoppedBy = "user";
          break;
        }
        const { token, previewOut } = list[i];
        update(i, { status: "preparing" });

        const built = await requestSwap({
          inputMint: token.mint,
          outputMint: sweepTarget.mint,
          amount: token.rawAmount,
          userPublicKey: user,
        });
        if (!stillValid()) return;
        if (!built.ok) {
          update(
            i,
            built.code === "NO_ROUTE"
              ? { status: "skipped", message: "Can't be traded right now. Left in your wallet." }
              : built.code === "PRICE_IMPACT"
                ? {
                    status: "skipped",
                    message:
                      "Too little available to sell this at a fair price. Left in your wallet.",
                  }
                : { status: "failed", message: built.message }
          );
          continue;
        }

        // The trade about to be signed must still match what was shown in the preview.
        const freshOut = Number(built.data.quote.outAmount);
        if (!(freshOut >= previewOut * MIN_FRESH_VS_PREVIEW)) {
          update(i, {
            status: "skipped",
            message: "The price moved - check the new amount and try again.",
          });
          setQuotes((prev) => ({
            ...prev,
            [quoteKey(token, sweepTarget.mint)]: {
              status: "ok",
              outAmount: built.data.quote.outAmount,
              at: Date.now(),
            },
          }));
          continue;
        }

        update(i, { status: "approve" });
        if (!stillValid()) return;
        const result = await executeSwap(
          built.data,
          connection,
          sendTransaction,
          (signature) => update(i, { status: "confirming", signature })
        );
        if (!stillValid()) return;

        if (result.status === "confirmed") {
          update(i, {
            status: "done",
            signature: result.signature,
            outAmount: built.data.quote.outAmount,
          });
          // Take the sold coin off the list straight away rather than waiting for the rescan.
          recentlySold.current.add(token.mint);
          setDust((d) =>
            d ? { ...d, tokens: d.tokens.filter((x) => x.mint !== token.mint) } : d
          );
          setSelected((prev) => prev.filter((m) => m !== token.mint));
        } else if (result.status === "rejected") {
          update(i, {
            status: "declined",
            message: "You declined this one in your wallet. Nothing was sent.",
          });
          leaveRest(i + 1);
          stoppedBy = "declined";
          break;
        } else if (result.status === "unconfirmed") {
          // Not a reason to stop: carry on with the next coin.
          update(i, {
            status: "unconfirmed",
            signature: result.signature,
            message: result.message,
          });
        } else {
          update(i, {
            status: "failed",
            signature: result.signature,
            message: result.message,
          });
        }
      }

      if (!stillValid()) return;
      setRun((r) => (r ? { ...r, finished: true, stoppedBy } : r));
      // Give the network a moment to reflect the new balances before looking again.
      rescanTimer.current = setTimeout(() => {
        if (stillValid()) void scanRef.current();
      }, RESCAN_DELAY_MS);
    } finally {
      if (runIdRef.current === myRun) submittingRef.current = false;
    }
  }

  /* ------------------------------------------------------------- render */

  const runSummary = useMemo(() => {
    if (!run) return null;
    const total = run.steps.length;
    const done = run.steps.filter((s) => s.status === "done");
    let received = 0;
    for (const s of done) {
      const n = s.outAmount ? rawToNumber(s.outAmount, run.targetDecimals) : null;
      if (n != null) received += n * run.targetMultiplier;
    }
    const activeIndex = run.steps.findIndex((s) =>
      ["preparing", "approve", "confirming"].includes(s.status)
    );
    const settled = run.steps.filter(
      (s) => !["waiting", "preparing", "approve", "confirming"].includes(s.status)
    ).length;
    const untouched = run.steps.filter((s) => s.status === "notstarted").length;
    const unconfirmed = run.steps.filter((s) => s.status === "unconfirmed").length;
    return { total, doneCount: done.length, received, activeIndex, settled, untouched, unconfirmed };
  }, [run]);

  const stepperText = (() => {
    if (!run || !runSummary || run.finished) return null;
    const i = runSummary.activeIndex;
    if (i < 0) return "Getting ready…";
    const n = `${i + 1} of ${runSummary.total}`;
    const s = run.steps[i];
    if (s.status === "approve") return `Approve ${n} in your wallet…`;
    if (s.status === "confirming") return `Finishing ${n} - this takes a few seconds…`;
    return `Getting ${n} ready…`;
  })();

  const header = (
    <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="label-mono">Leftover coin sweeper</span>
          {demoMode && (
            <span className="rounded-md border border-dust/50 px-2 py-1 font-mono text-[11px] leading-snug tracking-wide text-dust">
              Demo wallet - real tokens, live prices, pretend balances
            </span>
          )}
        </div>
        <h2 className="mt-3 font-display text-3xl leading-[1.08] tracking-tight text-bone sm:text-4xl">
          Turn <em className="italic text-dust">forgotten coins</em> into
          something you want to own
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-mute">
          We look up what every small leftover in your wallet is worth today.{" "}
          <CoinGeckoAttribution />
        </p>
      </div>

      {activeAddress && (
        <button
          type="button"
          onClick={() => void scan()}
          disabled={loading || sweeping}
          className="btn-ghost btn-sm min-h-10 shrink-0 self-start"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Check again
        </button>
      )}
    </div>
  );

  let body: ReactNode;

  if (!activeAddress) {
    body = (
      <div className="ds-connect panel-inset relative mt-7 overflow-hidden border border-line px-5 py-10 text-center sm:py-14">
        <SandField toX={43} toY={72} />
        <div className="relative">
          <p className="mx-auto max-w-md text-base leading-relaxed text-bone">
            Connect your wallet to see your leftover coins - or look around with
            the demo wallet first. Nothing is sent in the demo.
          </p>
          <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => openWalletModal(true)}
              className="btn-primary w-full sm:w-auto"
            >
              Connect wallet
            </button>
            <button
              type="button"
              onClick={onEnableDemo}
              className="btn-ghost w-full bg-panel! sm:w-auto"
            >
              Try the demo wallet
            </button>
          </div>
        </div>
      </div>
    );
  } else if (loading && !dust) {
    body = (
      <div className="mt-7">
        <div role="status" className="flex items-center gap-2.5 text-sm text-mute">
          <Spinner className="h-4 w-4 text-dust" />
          <span>
            Looking through {demoMode ? "the demo" : "your"} wallet and checking
            today&apos;s prices…
          </span>
        </div>
        <div aria-hidden="true" className="mt-5 grid gap-6 lg:grid-cols-5">
          <div className="space-y-2 lg:col-span-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-[var(--radius-tile)] border border-line px-4 py-3"
              >
                <div className="ds-skel h-5 w-5 rounded-md" />
                <div className="ds-skel h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-2">
                  <div className="ds-skel h-3.5 w-24 rounded" />
                  <div className="ds-skel h-3 w-36 rounded" />
                </div>
                <div className="ds-skel h-4 w-14 rounded" />
              </div>
            ))}
          </div>
          <div className="ds-skel hidden min-h-56 rounded-[var(--radius-panel)] lg:col-span-2 lg:block" />
        </div>
      </div>
    );
  } else if (scanError && !dust) {
    body = (
      <div
        role="alert"
        className="panel-inset mt-7 border border-line px-5 py-10 text-center"
      >
        <StatusGlyph kind="alert" className="mx-auto h-6 w-6 text-warn" />
        <p className="mx-auto mt-3 max-w-md text-sm font-medium text-bone">{scanError}</p>
        <button
          type="button"
          onClick={() => void scan()}
          className="btn-ghost btn-sm mt-5 min-h-10"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try again
        </button>
      </div>
    );
  } else if (dust) {
    const allSelected =
      sweepable.length > 0 &&
      sweepable.every(
        (t) => selected.includes(t.mint) || isBlocked(t) || isLow(t)
      );
    const blockedCount = sweepable.filter(isBlocked).length;
    const lowUnticked = sweepable.filter(
      (t) => isLow(t) && !selected.includes(t.mint)
    ).length;
    const shownTotal = target
      ? preview.total * (target.uiAmountMultiplier ?? 1)
      : preview.total;
    const count = selectedTokens.length;
    const sendCount =
      preview.pending === 0 && preview.ok > 0 ? preview.ok : count;
    const previewReady = count > 0 && preview.pending === 0;
    const canAct = !sweeping && count > 0 && target != null && previewReady && preview.ok > 0;

    // Visual only: which of the four preview states is on screen, for the cross-fade.
    const previewView =
      count === 0 || !target
        ? "empty"
        : preview.pending > 0
          ? "pending"
          : preview.ok > 0
            ? "ok"
            : "none";
    // Visual only: the step and target logo shown in the progress lane.
    const activeStep =
      run && runSummary && !run.finished && runSummary.activeIndex >= 0
        ? run.steps[runSummary.activeIndex]
        : null;
    const runTarget = run
      ? assets.find((a) => a.symbol === run.targetSymbol) ?? null
      : null;

    body = (
      <>
        {!dust.pricingAvailable && (
          <div
            role="status"
            className="mt-6 flex items-start gap-2.5 rounded-[var(--radius-tile)] border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-bone"
          >
            <StatusGlyph kind="info" className="mt-0.5 h-4 w-4 text-warn" />
            <span>
              {dust.pricingMessage ||
                "Live prices are unavailable right now, so we can't tell what these coins are worth."}
            </span>
          </div>
        )}
        {scanError && (
          <div
            role="alert"
            className="mt-6 rounded-[var(--radius-tile)] border border-down/40 bg-down/10 px-4 py-3 text-sm text-bone"
          >
            {scanError}
          </div>
        )}

        <div className="mt-7 grid items-start gap-6 lg:grid-cols-5">
          {/* ------------------------------------------------ token list */}
          <div className="min-w-0 space-y-3 lg:col-span-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="label-mono">
                Leftover coins you can convert ({sweepable.length})
              </h3>
              {sweepable.length > 0 && (
                <button
                  type="button"
                  disabled={sweeping}
                  onClick={() => (allSelected ? setSelected([]) : selectAll())}
                  className="-mr-2 inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-xs font-semibold text-lime underline-offset-4 hover:underline disabled:text-faint disabled:no-underline"
                >
                  {allSelected ? "Select none" : "Select all"}
                </button>
              )}
            </div>

            {sweepable.length === 0 ? (
              <div className="panel-inset border border-line p-6 text-sm leading-relaxed text-mute">
                {dust.pricingAvailable
                  ? "Nothing to tidy up - we didn't find any small leftover coins that can be sold in this wallet."
                  : "We can't tell which coins can be converted until prices are back."}
              </div>
            ) : (
              <ul className="space-y-2">
                {sweepable.map((t, index) => {
                  const q = quoteFor(t);
                  const blocked = q.status === "noroute" || q.status === "impact";
                  const value = assessQuote(t, q, target);
                  const checked = selected.includes(t.mint);
                  return (
                    <li
                      key={t.mint}
                      className="rise-in"
                      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
                    >
                      <label
                        data-picked={checked}
                        className={`ds-row relative flex min-h-16 items-center gap-3 rounded-[var(--radius-tile)] border px-3.5 py-3 sm:px-4 ${
                          checked
                            ? "border-dust/35 bg-panel-2"
                            : "border-line bg-transparent"
                        } ${
                          blocked || sweeping
                            ? "cursor-not-allowed"
                            : "cursor-pointer hover:border-faint"
                        } ${blocked ? "opacity-50" : ""} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-lime`}
                      >
                        <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={blocked || sweeping}
                            onChange={() => toggle(t.mint)}
                            className="peer absolute inset-0 h-5 w-5 cursor-[inherit] appearance-none rounded-md border border-faint bg-ink transition-colors checked:border-dust checked:bg-dust disabled:border-line focus-visible:outline-none!"
                          />
                          <CheckMark className="ds-tick pointer-events-none relative h-3.5 w-3.5 text-ink" />
                        </span>
                        <TokenLogo src={t.imageUrl} symbol={t.symbol} size={36} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="truncate text-sm font-bold text-bone">
                              {t.symbol}
                            </span>
                            <span className="truncate text-xs text-mute">
                              {t.name}
                            </span>
                          </div>
                          <div className="num mt-0.5 text-xs text-mute">
                            {q.status === "impact" ? (
                              <span className="font-sans">
                                Too little available to sell this at a fair
                                price
                              </span>
                            ) : blocked ? (
                              <span className="font-sans">
                                Can&apos;t be traded
                                {target ? ` for ${target.symbol}` : ""} right now
                              </span>
                            ) : value.low && value.outUsd != null ? (
                              <span className="font-sans font-medium text-warn">
                                You&apos;d only get about{" "}
                                {formatUsd(value.outUsd)} for this{" "}
                                {formatUsd(t.valueUsd)} coin right now
                                {checked ? "" : " - tick to include it anyway"}
                              </span>
                            ) : (
                              <>You have {formatAmount(t.balance)}</>
                            )}
                          </div>
                        </div>
                        <div className="num shrink-0 text-right">
                          <div className={`text-sm ${checked ? "text-dust" : "text-bone"}`}>
                            {t.priceUsd != null ? formatUsd(t.valueUsd) : "-"}
                          </div>
                          <ChangeBadge value={t.change24h} />
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}

            {coreCount > 0 && (
              <p className="flex items-start gap-2.5 pt-1 text-xs leading-relaxed text-mute">
                <span aria-hidden="true" className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-lime" />
                <span>
                  Your {coreCount} larger {coreCount === 1 ? "holding is" : "holdings are"}{" "}
                  left untouched - only small leftovers are listed here.
                </span>
              </p>
            )}

            {dust.pricingAvailable && dead.length > 0 && (
              <details className="group rounded-[var(--radius-tile)] border border-line">
                <summary className="flex min-h-11 list-none items-center justify-between gap-2 rounded-[var(--radius-tile)] px-4 py-2.5 text-xs font-semibold text-mute [&::-webkit-details-marker]:hidden">
                  <span>Can&apos;t be sold right now ({dead.length})</span>
                  <ChevronDown
                    className="h-4 w-4 text-faint transition group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <ul className="divide-y divide-line border-t border-line px-4">
                  {dead.map((t) => (
                    <li key={t.mint} className="rise-in flex items-center gap-3 py-2.5">
                      <TokenLogo
                        src={t.imageUrl}
                        symbol={t.symbol}
                        size={28}
                        className="opacity-50"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-mute">
                          {t.symbol}{" "}
                          <span className="font-normal text-faint">{t.name}</span>
                        </div>
                        <div className="text-xs text-faint">
                          {t.statusReason || "No buyers found for this coin right now."}
                        </div>
                      </div>
                      <div className="num shrink-0 text-right text-xs text-faint">
                        {t.priceUsd != null ? formatUsd(t.valueUsd) : "-"}
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-line px-4 py-2.5 text-xs leading-relaxed text-faint">
                  We leave these alone so you don&apos;t pay a fee for a trade
                  that won&apos;t work.
                </p>
              </details>
            )}
          </div>

          {/* --------------------------------------------- target + CTA */}
          <div className="flex min-w-0 flex-col rounded-[var(--radius-panel)] border border-line bg-ink p-4 sm:p-5 lg:col-span-2">
            <fieldset disabled={sweeping} className="min-w-0">
              <legend className="label-mono">Convert them into</legend>
              {assets.length === 0 ? (
                <div className="mt-3 rounded-[var(--radius-tile)] border border-line p-4 text-xs text-mute">
                  {stocksError ? (
                    "We couldn't load the list of stocks right now."
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <Spinner className="h-3.5 w-3.5" />
                      Loading your options…
                    </span>
                  )}
                </div>
              ) : (
                <div role="radiogroup" aria-label="Convert them into" className="mt-3 grid grid-cols-1 gap-2 min-[440px]:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                  {assets.map((asset) => {
                    const active = asset.symbol === target?.symbol;
                    return (
                      <button
                        key={asset.symbol}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => chooseTarget(asset.symbol)}
                        className={`ds-press flex min-h-14 min-w-0 items-center gap-2.5 rounded-[var(--radius-tile)] border px-2.5 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${
                          active
                            ? "border-lime bg-panel-2 ring-2 ring-lime/30"
                            : "border-line bg-panel hover:border-faint"
                        }`}
                      >
                        <TokenLogo
                          src={asset.iconUrl}
                          symbol={asset.symbol}
                          size={30}
                          accentColor={asset.accentColor}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-bold text-bone">
                            {asset.category === "Stablecoin"
                              ? "US dollars"
                              : asset.category === "Commodity"
                                ? "Gold fund"
                                : asset.underlying}
                          </span>
                          <span className="num block truncate text-[11px] text-mute">
                            {asset.symbol} ·{" "}
                            {asset.priceUsd != null
                              ? formatUsd(asset.priceUsd)
                              : "Price unavailable"}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {target && (
                <p className="mt-3 text-xs leading-relaxed text-mute">
                  {target.description}
                </p>
              )}
            </fieldset>

            {/* live preview */}
            <div aria-live="polite" className="mt-5 border-t border-line pt-4">
              <div className="num flex items-center justify-between text-xs text-mute">
                <span>
                  {count} {count === 1 ? "coin" : "coins"} selected
                </span>
                <span className="text-dust">
                  {count === 0
                    ? "-"
                    : `${selectedAllPriced ? "" : "at least "}${formatUsd(selectedValueUsd)}`}
                </span>
              </div>
              <div className="mt-4">
                <Crossfade id={previewView}>
                  {count === 0 || !target ? (
                    <p className="text-sm text-mute">
                      {target
                        ? "Tick at least one coin to see what you'd get."
                        : "Pick what to convert into once the list has loaded."}
                    </p>
                  ) : preview.pending > 0 ? (
                    <p className="flex items-center gap-2 text-sm text-mute">
                      <Spinner className="h-4 w-4 text-lime" />
                      Checking what you&apos;d get…
                    </p>
                  ) : preview.ok > 0 ? (
                    <>
                      <p className="label-mono">You&apos;ll get about</p>
                      <p className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-lime">
                        <TokenLogo
                          src={target.iconUrl}
                          symbol={target.symbol}
                          size={28}
                          accentColor={target.accentColor}
                          className="self-center"
                        />
                        <AnimatedNumber
                          value={shownTotal}
                          format={formatAmount}
                          memory={amountMemory}
                          memoryKey={`${activeAddress}:${target.symbol}`}
                          className="num text-4xl leading-none sm:text-[2.75rem]"
                        />{" "}
                        <span className="font-display text-2xl italic leading-none">
                          {target.symbol}
                        </span>
                      </p>
                      {preview.totalUsd != null && (
                        <p className="num mt-2 text-sm text-mute">
                          ≈ {formatUsd(preview.totalUsd)}
                        </p>
                      )}
                      {preview.totalUsd == null && (
                        <p className="mt-2 text-xs leading-relaxed text-warn">
                          We can&apos;t show this in dollars right now because{" "}
                          {target.symbol}&apos;s price is unavailable, so we
                          can&apos;t compare it with what your coins are worth.
                        </p>
                      )}
                      <p className="mt-3 text-xs leading-relaxed text-faint">
                        From a live trade preview; the final amount can move
                        slightly. Each trade has a small network fee, and the
                        first time you receive a given stock token the network
                        also charges a small one-time account deposit (about
                        0.002 SOL).
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-mute">
                      We couldn&apos;t get a live preview right now.
                    </p>
                  )}
                </Crossfade>
                {count > 0 && preview.pending === 0 && preview.errors > 0 && (
                  <p className="mt-2 text-xs leading-relaxed text-warn">
                    {preview.ok > 0
                      ? `Preview unavailable for ${preview.errors} ${
                          preview.errors === 1 ? "coin" : "coins"
                        }, so ${preview.errors === 1 ? "it isn't" : "they aren't"} counted above. `
                      : ""}
                    <button
                      type="button"
                      onClick={retryPreview}
                      className="-my-3 py-3 font-semibold underline underline-offset-2"
                    >
                      Try again
                    </button>
                  </p>
                )}
                {blockedCount > 0 && target && (
                  <p className="mt-2 text-xs leading-relaxed text-mute">
                    {blockedCount} {blockedCount === 1 ? "coin" : "coins"}{" "}
                    can&apos;t be traded for {target.symbol} at a fair price
                    right now, so we unticked{" "}
                    {blockedCount === 1 ? "it" : "them"}. Another choice above
                    may work.
                  </p>
                )}
                {lowUnticked > 0 && (
                  <p className="mt-2 text-xs leading-relaxed text-warn">
                    {lowUnticked} {lowUnticked === 1 ? "coin" : "coins"} would
                    sell for noticeably less than{" "}
                    {lowUnticked === 1 ? "it is" : "they are"} worth, so we
                    left {lowUnticked === 1 ? "it" : "them"} unticked. Tick{" "}
                    {lowUnticked === 1 ? "it" : "them"} in the list if you
                    still want to sell.
                  </p>
                )}
              </div>
            </div>

            {/* CTA */}
            <div className="mt-5">
              {demoMode ? (
                <button
                  type="button"
                  disabled={!canAct}
                  onClick={showDemoPreview}
                  className={CTA_CLASS}
                >
                  Preview sweep (demo - nothing is sent)
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canAct}
                  onClick={() => void runSweep()}
                  className={CTA_CLASS}
                >
                  {sweeping ? (
                    <>
                      <Spinner className="h-4 w-4" />
                      Converting…
                    </>
                  ) : (
                    <>
                      Convert {sendCount > 0 ? sendCount : ""}{" "}
                      {sendCount === 1 ? "coin" : "coins"}
                      {target ? ` into ${target.symbol}` : ""}
                    </>
                  )}
                </button>
              )}
              {!demoMode && !sweeping && sendCount > 1 && (
                <p className="mt-2.5 text-center text-xs leading-relaxed text-mute">
                  Your wallet will ask you to approve each coin separately -{" "}
                  {sendCount} approvals.
                </p>
              )}

              {demoPreview && (
                <div
                  role="status"
                  className="ds-land mt-3 rounded-[var(--radius-tile)] border border-dust/45 bg-dust/5 p-3.5 text-sm leading-relaxed text-bone"
                >
                  <p>
                    <strong className="text-dust">Demo preview:</strong> this would convert{" "}
                    {demoPreview.count} {demoPreview.count === 1 ? "token" : "tokens"}{" "}
                    into{" "}
                    {demoPreview.total != null
                      ? `about ${formatAmount(demoPreview.total)} ${demoPreview.symbol}`
                      : demoPreview.symbol}
                    . No transaction was sent. Connect a wallet to do it for
                    real.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onExitDemo();
                      openWalletModal(true);
                    }}
                    className="mt-1 inline-flex min-h-10 items-center text-xs font-semibold text-lime underline underline-offset-4"
                  >
                    Connect a wallet
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ---------------------------------------------- sweep progress */}
        {run && runSummary && (
          <div className="rise-in mt-6 rounded-[var(--radius-panel)] border border-line bg-ink p-4 sm:p-5">
            <div aria-live="polite" className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-bone">
                {run.finished ? (
                  runSummary.doneCount > 0 ? (
                    <span className="ds-ring ds-ring-round flex rounded-full text-lime">
                      <StatusGlyph kind="done" className="h-5 w-5" />
                    </span>
                  ) : (
                    <StatusGlyph kind="info" className="h-5 w-5 text-mute" />
                  )
                ) : (
                  <Spinner className="h-5 w-5 text-lime" />
                )}
                <span>
                  {run.finished
                    ? runSummary.doneCount > 0
                      ? `Converted ${runSummary.doneCount} of ${runSummary.total} ${
                          runSummary.total === 1 ? "coin" : "coins"
                        } into about ${formatAmount(runSummary.received)} ${run.targetSymbol}.`
                      : runSummary.unconfirmed > 0
                        ? "We couldn't confirm the result - check the receipts below."
                        : "Nothing was converted."
                    : stepperText}
                </span>
              </div>
              {run.finished ? (
                <button
                  type="button"
                  onClick={() => setRun(null)}
                  className="btn-ghost btn-sm min-h-10"
                >
                  Dismiss
                </button>
              ) : (
                runSummary.total > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      stopRef.current = true;
                    }}
                    className="btn-ghost btn-sm min-h-10"
                  >
                    Stop after this one
                  </button>
                )
              )}
            </div>

            {run.finished && run.stoppedBy && runSummary.untouched > 0 && (
              <p className="mt-2 text-xs leading-relaxed text-mute">
                {run.stoppedBy === "declined"
                  ? "You declined a request in your wallet, so we stopped there."
                  : "You asked us to stop."}{" "}
                The remaining {runSummary.untouched}{" "}
                {runSummary.untouched === 1 ? "coin was" : "coins were"} left
                untouched.
              </p>
            )}

            {activeStep &&
              (activeStep.status === "preparing" ||
                activeStep.status === "approve" ||
                activeStep.status === "confirming") && (
                <SweepLane
                  key={activeStep.mint}
                  stage={activeStep.status}
                  coin={
                    <TokenLogo
                      src={activeStep.imageUrl}
                      symbol={activeStep.symbol}
                      size={24}
                    />
                  }
                  target={
                    <TokenLogo
                      src={runTarget?.iconUrl}
                      symbol={run.targetSymbol}
                      size={28}
                      accentColor={runTarget?.accentColor}
                    />
                  }
                />
              )}

            <div
              className="mt-4 flex gap-1"
              role="progressbar"
              aria-label="Conversion progress"
              aria-valuemin={0}
              aria-valuemax={runSummary.total}
              aria-valuenow={runSummary.settled}
            >
              {run.steps.map((s) => {
                const state =
                  s.status === "done"
                    ? "done"
                    : s.status === "preparing" ||
                        s.status === "approve" ||
                        s.status === "confirming"
                      ? "active"
                      : s.status === "waiting"
                        ? "waiting"
                        : "other";
                return (
                  <span
                    key={s.mint}
                    data-state={state}
                    className="ds-seg h-1.5 min-w-0 flex-1 rounded-full bg-line"
                  >
                    <span
                      className={`ds-seg-fill absolute inset-0 rounded-full ${
                        state === "done" ? "bg-lime" : "bg-faint"
                      }`}
                    />
                  </span>
                );
              })}
            </div>

            <ol className="mt-3 divide-y divide-line">
              {run.steps.map((s, i) => {
                const live =
                  s.status === "preparing" ||
                  s.status === "approve" ||
                  s.status === "confirming";
                return (
                  <li
                    key={s.mint}
                    className={`flex min-h-14 items-center gap-3 py-2.5 ${
                      s.status === "done" ? "ds-land" : ""
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`num w-5 shrink-0 text-center text-[11px] ${
                        live ? "text-lime" : "text-faint"
                      }`}
                    >
                      {i + 1}
                    </span>
                    <StepIcon status={s.status} />
                    <TokenLogo src={s.imageUrl} symbol={s.symbol} size={26} />
                    <div className="min-w-0 flex-1">
                      <div
                        className={`truncate text-sm font-semibold ${
                          s.status === "waiting" || s.status === "notstarted"
                            ? "text-mute"
                            : "text-bone"
                        }`}
                      >
                        {s.symbol}
                      </div>
                      <div
                        className={`text-xs leading-relaxed ${
                          s.status === "done" ? "num text-lime" : "text-mute"
                        }`}
                      >
                        {stepText(s, run)}
                      </div>
                    </div>
                    {s.signature && (
                      <a
                        href={solscanTxUrl(s.signature)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ds-fade-in inline-flex min-h-10 shrink-0 items-center gap-1 text-xs font-semibold text-lime underline-offset-4 hover:underline"
                      >
                        View receipt
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        <span className="sr-only"> for {s.symbol} (opens Solscan)</span>
                      </a>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </>
    );
  }

  return (
    <section
      id="sweep"
      aria-label="Leftover coin sweeper"
      className="panel p-5 sm:p-8"
    >
      {header}
      {body}
    </section>
  );
}

/** The one filled button of the sweeper. Wraps on narrow screens instead of overflowing. */
const CTA_CLASS =
  "btn-primary h-auto! min-h-12 w-full whitespace-normal! px-5! py-3! text-center leading-snug!";

function stepText(step: SweepStep, run: SweepRun): string {
  switch (step.status) {
    case "waiting":
      return "Waiting its turn";
    case "preparing":
      return "Getting the trade ready…";
    case "approve":
      return "Waiting for you to approve in your wallet…";
    case "confirming":
      return "Approved - finishing up…";
    case "done": {
      const n = step.outAmount
        ? rawToNumber(step.outAmount, run.targetDecimals)
        : null;
      return n != null
        ? `Done - about ${formatAmount(n * run.targetMultiplier)} ${run.targetSymbol}`
        : "Done";
    }
    default:
      return step.message || "";
  }
}

function StepIcon({ status }: { status: StepStatus }) {
  const cls = "h-4 w-4 shrink-0";
  switch (status) {
    case "done":
      return <StatusGlyph kind="done" className={`${cls} text-lime`} label="Done" />;
    case "failed":
      return <StatusGlyph kind="failed" className={`${cls} text-down`} label="Failed" />;
    case "skipped":
    case "declined":
      return <StatusGlyph kind="skipped" className={`${cls} text-warn`} label="Skipped" />;
    case "unconfirmed":
      return <StatusGlyph kind="alert" className={`${cls} text-warn`} label="Not confirmed" />;
    case "preparing":
    case "approve":
    case "confirming":
      return <Spinner className={`${cls} text-lime`} label="In progress" />;
    default:
      return <StatusGlyph kind="idle" className={`${cls} text-faint`} label="Not started" />;
  }
}
