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
import {
  AlertCircle,
  ArrowRight,
  Ban,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  ExternalLink,
  FlaskConical,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  XCircle,
} from "lucide-react";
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
  if (value == null) return <span className="text-xs text-zinc-400">—</span>;
  return (
    <span
      className={`text-xs font-medium ${
        value >= 0 ? "text-emerald-600" : "text-rose-600"
      }`}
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
  /** Coins confirmed sold in this session — never auto-ticked if a lagging scan still lists them. */
  const recentlySold = useRef(new Set<string>());
  const rescanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  // Coins that can't be traded into the chosen asset — or that would sell for much less than
  // they're worth — are unticked automatically. Poor-value coins can be ticked again by hand.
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
                  ? { ...s, status: "notstarted", message: "Not started — left untouched." }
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
            message: "The price moved — check the new amount and try again.",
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
    if (s.status === "confirming") return `Finishing ${n} — this takes a few seconds…`;
    return `Getting ${n} ready…`;
  })();

  const header = (
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Leftover coin sweeper
          </span>
          {demoMode && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Demo wallet — real tokens, live prices, pretend balances
            </span>
          )}
        </div>
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-zinc-950">
          Turn forgotten coins into something you want to own
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          We look up what every small leftover in your wallet is worth today.{" "}
          <CoinGeckoAttribution />
        </p>
      </div>

      {activeAddress && (
        <button
          type="button"
          onClick={() => void scan()}
          disabled={loading || sweeping}
          className="inline-flex shrink-0 items-center gap-2 self-start rounded-full border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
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
      <div className="mt-6 rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-8 text-center">
        <Wallet className="mx-auto h-6 w-6 text-zinc-400" aria-hidden="true" />
        <p className="mx-auto mt-2 max-w-md text-sm font-medium text-zinc-700">
          Connect your wallet to see your leftover coins — or look around with
          the demo wallet first. Nothing is sent in the demo.
        </p>
        <div className="mt-4 flex flex-col items-center justify-center gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => openWalletModal(true)}
            className="inline-flex items-center gap-2 rounded-full bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            Connect wallet
          </button>
          <button
            type="button"
            onClick={onEnableDemo}
            className="inline-flex items-center gap-2 rounded-full border border-zinc-300 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-800 hover:bg-zinc-100"
          >
            <FlaskConical className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Try the demo wallet
          </button>
        </div>
      </div>
    );
  } else if (loading && !dust) {
    body = (
      <div
        role="status"
        className="mt-6 flex items-center justify-center gap-2 py-12 text-sm text-zinc-500"
      >
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Looking through {demoMode ? "the demo" : "your"} wallet and checking
        today&apos;s prices…
      </div>
    );
  } else if (scanError && !dust) {
    body = (
      <div
        role="alert"
        className="mt-6 rounded-2xl border border-zinc-200 bg-zinc-50 p-8 text-center"
      >
        <AlertCircle className="mx-auto h-6 w-6 text-amber-600" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium text-zinc-800">{scanError}</p>
        <button
          type="button"
          onClick={() => void scan()}
          className="mt-4 inline-flex items-center gap-2 rounded-full bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800"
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

    body = (
      <>
        {!dust.pricingAvailable && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {dust.pricingMessage ||
                "Live prices are unavailable right now, so we can't tell what these coins are worth."}
            </span>
          </div>
        )}
        {scanError && (
          <div role="alert" className="mt-5 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {scanError}
          </div>
        )}

        <div className="mt-6 grid gap-6 lg:grid-cols-5">
          {/* ------------------------------------------------ token list */}
          <div className="space-y-3 lg:col-span-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-zinc-900">
                Leftover coins you can convert ({sweepable.length})
              </h3>
              {sweepable.length > 0 && (
                <button
                  type="button"
                  disabled={sweeping}
                  onClick={() => (allSelected ? setSelected([]) : selectAll())}
                  className="rounded-md text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-50"
                >
                  {allSelected ? "Select none" : "Select all"}
                </button>
              )}
            </div>

            {sweepable.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-6 text-sm text-zinc-600">
                {dust.pricingAvailable
                  ? "Nothing to tidy up — we didn't find any small leftover coins that can be sold in this wallet."
                  : "We can't tell which coins can be converted until prices are back."}
              </div>
            ) : (
              <ul className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200">
                {sweepable.map((t) => {
                  const q = quoteFor(t);
                  const blocked = q.status === "noroute" || q.status === "impact";
                  const value = assessQuote(t, q, target);
                  const checked = selected.includes(t.mint);
                  return (
                    <li key={t.mint}>
                      <label
                        className={`flex items-center gap-3 px-3.5 py-3 sm:px-4 ${
                          blocked || sweeping
                            ? "cursor-not-allowed"
                            : "cursor-pointer hover:bg-zinc-50"
                        } ${blocked ? "bg-zinc-50/70" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={blocked || sweeping}
                          onChange={() => toggle(t.mint)}
                          className="h-4 w-4 shrink-0 rounded border-zinc-300 accent-emerald-600"
                        />
                        <TokenLogo src={t.imageUrl} symbol={t.symbol} size={36} />
                        <div className={`min-w-0 flex-1 ${blocked ? "opacity-60" : ""}`}>
                          <div className="flex items-baseline gap-2">
                            <span className="truncate text-sm font-semibold text-zinc-900">
                              {t.symbol}
                            </span>
                            <span className="truncate text-xs text-zinc-500">
                              {t.name}
                            </span>
                          </div>
                          <div className="tabular text-xs text-zinc-500">
                            {q.status === "impact" ? (
                              <span className="font-medium text-amber-700">
                                Too little available to sell this at a fair
                                price
                              </span>
                            ) : blocked ? (
                              <span className="font-medium text-amber-700">
                                Can&apos;t be traded
                                {target ? ` for ${target.symbol}` : ""} right now
                              </span>
                            ) : value.low && value.outUsd != null ? (
                              <span className="font-medium text-amber-700">
                                You&apos;d only get about{" "}
                                {formatUsd(value.outUsd)} for this{" "}
                                {formatUsd(t.valueUsd)} coin right now
                                {checked ? "" : " — tick to include it anyway"}
                              </span>
                            ) : (
                              <>You have {formatAmount(t.balance)}</>
                            )}
                          </div>
                        </div>
                        <div className="tabular shrink-0 text-right">
                          <div className="text-sm font-semibold text-zinc-900">
                            {t.priceUsd != null ? formatUsd(t.valueUsd) : "—"}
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
              <p className="flex items-start gap-2 text-xs text-zinc-500">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>
                  Your {coreCount} larger {coreCount === 1 ? "holding is" : "holdings are"}{" "}
                  left untouched — only small leftovers are listed here.
                </span>
              </p>
            )}

            {dust.pricingAvailable && dead.length > 0 && (
              <details className="group rounded-2xl border border-zinc-200 bg-zinc-50">
                <summary className="flex list-none items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-semibold text-zinc-700 [&::-webkit-details-marker]:hidden">
                  <span>Can&apos;t be sold right now ({dead.length})</span>
                  <ChevronDown
                    className="h-4 w-4 text-zinc-400 transition group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <ul className="divide-y divide-zinc-200/70 border-t border-zinc-200 px-4">
                  {dead.map((t) => (
                    <li key={t.mint} className="flex items-center gap-3 py-2.5">
                      <TokenLogo src={t.imageUrl} symbol={t.symbol} size={28} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-zinc-800">
                          {t.symbol}{" "}
                          <span className="font-normal text-zinc-500">{t.name}</span>
                        </div>
                        <div className="text-xs text-zinc-500">
                          {t.statusReason || "No buyers found for this coin right now."}
                        </div>
                      </div>
                      <div className="tabular shrink-0 text-right text-xs text-zinc-500">
                        {t.priceUsd != null ? formatUsd(t.valueUsd) : "—"}
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-zinc-200 px-4 py-2.5 text-xs text-zinc-500">
                  We leave these alone so you don&apos;t pay a fee for a trade
                  that won&apos;t work.
                </p>
              </details>
            )}
          </div>

          {/* --------------------------------------------- target + CTA */}
          <div className="flex flex-col rounded-2xl border border-zinc-200 bg-zinc-50 p-4 sm:p-5 lg:col-span-2">
            <fieldset disabled={sweeping}>
              <legend className="text-sm font-semibold text-zinc-900">
                Convert them into
              </legend>
              {assets.length === 0 ? (
                <div className="mt-2 rounded-xl border border-zinc-200 bg-white p-4 text-xs text-zinc-500">
                  {stocksError ? (
                    "We couldn't load the list of stocks right now."
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Loading your options…
                    </span>
                  )}
                </div>
              ) : (
                <div role="radiogroup" aria-label="Convert them into" className="mt-2 grid grid-cols-2 gap-2">
                  {assets.map((asset) => {
                    const active = asset.symbol === target?.symbol;
                    return (
                      <button
                        key={asset.symbol}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => chooseTarget(asset.symbol)}
                        className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition ${
                          active
                            ? "border-emerald-600 bg-white ring-2 ring-emerald-600/25"
                            : "border-zinc-200 bg-white hover:border-zinc-300"
                        }`}
                      >
                        <TokenLogo
                          src={asset.iconUrl}
                          symbol={asset.symbol}
                          size={28}
                          accentColor={asset.accentColor}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-bold text-zinc-900">
                            {asset.category === "Stablecoin"
                              ? "US dollars"
                              : asset.category === "Commodity"
                                ? "Gold fund"
                                : asset.underlying}
                          </span>
                          <span className="tabular block truncate text-[11px] text-zinc-500">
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
                <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                  {target.description}
                </p>
              )}
            </fieldset>

            {/* live preview */}
            <div
              aria-live="polite"
              className="mt-4 rounded-xl border border-zinc-200 bg-white p-4"
            >
              <div className="tabular flex items-center justify-between text-xs text-zinc-500">
                <span>
                  {count} {count === 1 ? "coin" : "coins"} selected
                </span>
                <span className="font-semibold text-zinc-900">
                  {count === 0
                    ? "—"
                    : `${selectedAllPriced ? "" : "at least "}${formatUsd(selectedValueUsd)}`}
                </span>
              </div>
              <div className="mt-3 border-t border-zinc-100 pt-3">
                {count === 0 || !target ? (
                  <p className="text-sm text-zinc-500">
                    {target
                      ? "Tick at least one coin to see what you'd get."
                      : "Pick what to convert into once the list has loaded."}
                  </p>
                ) : preview.pending > 0 ? (
                  <p className="flex items-center gap-2 text-sm text-zinc-600">
                    <Loader2 className="h-4 w-4 animate-spin text-emerald-600" aria-hidden="true" />
                    Checking what you&apos;d get…
                  </p>
                ) : preview.ok > 0 ? (
                  <>
                    <p className="text-xs text-zinc-500">You&apos;ll get about</p>
                    <p className="tabular mt-0.5 flex items-center gap-2 text-xl font-bold text-emerald-700">
                      <TokenLogo
                        src={target.iconUrl}
                        symbol={target.symbol}
                        size={22}
                        accentColor={target.accentColor}
                      />
                      {formatAmount(shownTotal)} {target.symbol}
                      {preview.totalUsd != null && (
                        <span className="text-sm font-semibold text-zinc-500">
                          · ≈ {formatUsd(preview.totalUsd)}
                        </span>
                      )}
                    </p>
                    {preview.totalUsd == null && (
                      <p className="mt-1 text-xs text-amber-700">
                        We can&apos;t show this in dollars right now because{" "}
                        {target.symbol}&apos;s price is unavailable, so we
                        can&apos;t compare it with what your coins are worth.
                      </p>
                    )}
                    <p className="mt-1 text-xs text-zinc-500">
                      From a live trade preview; the final amount can move
                      slightly. Each trade has a small network fee, and the
                      first time you receive a given stock token the network
                      also charges a small one-time account deposit (about
                      0.002 SOL).
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-zinc-600">
                    We couldn&apos;t get a live preview right now.
                  </p>
                )}
                {count > 0 && preview.pending === 0 && preview.errors > 0 && (
                  <p className="mt-2 text-xs text-amber-700">
                    {preview.ok > 0
                      ? `Preview unavailable for ${preview.errors} ${
                          preview.errors === 1 ? "coin" : "coins"
                        }, so ${preview.errors === 1 ? "it isn't" : "they aren't"} counted above. `
                      : ""}
                    <button
                      type="button"
                      onClick={retryPreview}
                      className="font-semibold underline underline-offset-2"
                    >
                      Try again
                    </button>
                  </p>
                )}
                {blockedCount > 0 && target && (
                  <p className="mt-2 text-xs text-zinc-500">
                    {blockedCount} {blockedCount === 1 ? "coin" : "coins"}{" "}
                    can&apos;t be traded for {target.symbol} at a fair price
                    right now, so we unticked{" "}
                    {blockedCount === 1 ? "it" : "them"}. Another choice above
                    may work.
                  </p>
                )}
                {lowUnticked > 0 && (
                  <p className="mt-2 text-xs text-amber-700">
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
            <div className="mt-4">
              {demoMode ? (
                <button
                  type="button"
                  disabled={!canAct}
                  onClick={showDemoPreview}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Preview sweep (demo — nothing is sent)
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canAct}
                  onClick={() => void runSweep()}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {sweeping ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Converting…
                    </>
                  ) : (
                    <>
                      Convert {sendCount > 0 ? sendCount : ""}{" "}
                      {sendCount === 1 ? "coin" : "coins"}
                      {target ? ` into ${target.symbol}` : ""}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              )}
              {!demoMode && !sweeping && sendCount > 1 && (
                <p className="mt-2 text-center text-xs text-zinc-500">
                  Your wallet will ask you to approve each coin separately —{" "}
                  {sendCount} approvals.
                </p>
              )}

              {demoPreview && (
                <div
                  role="status"
                  className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950"
                >
                  <p>
                    <strong>Demo preview:</strong> this would convert{" "}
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
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 underline underline-offset-2"
                  >
                    <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    Connect a wallet
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ---------------------------------------------- sweep progress */}
        {run && runSummary && (
          <div className="mt-6 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
            <div aria-live="polite" className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                {run.finished ? (
                  runSummary.doneCount > 0 ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Info className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                  )
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-600" aria-hidden="true" />
                )}
                <span>
                  {run.finished
                    ? runSummary.doneCount > 0
                      ? `Converted ${runSummary.doneCount} of ${runSummary.total} ${
                          runSummary.total === 1 ? "coin" : "coins"
                        } into about ${formatAmount(runSummary.received)} ${run.targetSymbol}.`
                      : runSummary.unconfirmed > 0
                        ? "We couldn't confirm the result — check the receipts below."
                        : "Nothing was converted."
                    : stepperText}
                </span>
              </div>
              {run.finished ? (
                <button
                  type="button"
                  onClick={() => setRun(null)}
                  className="rounded-full border border-zinc-200 px-3.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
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
                    className="rounded-full border border-zinc-200 px-3.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                  >
                    Stop after this one
                  </button>
                )
              )}
            </div>

            {run.finished && run.stoppedBy && runSummary.untouched > 0 && (
              <p className="mt-1.5 text-xs text-zinc-600">
                {run.stoppedBy === "declined"
                  ? "You declined a request in your wallet, so we stopped there."
                  : "You asked us to stop."}{" "}
                The remaining {runSummary.untouched}{" "}
                {runSummary.untouched === 1 ? "coin was" : "coins were"} left
                untouched.
              </p>
            )}

            <div
              className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-100"
              role="progressbar"
              aria-label="Conversion progress"
              aria-valuemin={0}
              aria-valuemax={runSummary.total}
              aria-valuenow={runSummary.settled}
            >
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{
                  width: `${(runSummary.settled / Math.max(1, runSummary.total)) * 100}%`,
                }}
              />
            </div>

            <ol className="mt-3 divide-y divide-zinc-100">
              {run.steps.map((s) => (
                <li key={s.mint} className="flex items-center gap-3 py-2.5">
                  <StepIcon status={s.status} />
                  <TokenLogo src={s.imageUrl} symbol={s.symbol} size={24} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-zinc-900">
                      {s.symbol}
                    </div>
                    <div className="text-xs text-zinc-500">
                      {stepText(s, run)}
                    </div>
                  </div>
                  {s.signature && (
                    <a
                      href={solscanTxUrl(s.signature)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      View receipt
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      <span className="sr-only"> for {s.symbol} (opens Solscan)</span>
                    </a>
                  )}
                </li>
              ))}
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
      className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-8"
    >
      {header}
      {body}
    </section>
  );
}

function stepText(step: SweepStep, run: SweepRun): string {
  switch (step.status) {
    case "waiting":
      return "Waiting its turn";
    case "preparing":
      return "Getting the trade ready…";
    case "approve":
      return "Waiting for you to approve in your wallet…";
    case "confirming":
      return "Approved — finishing up…";
    case "done": {
      const n = step.outAmount
        ? rawToNumber(step.outAmount, run.targetDecimals)
        : null;
      return n != null
        ? `Done — about ${formatAmount(n * run.targetMultiplier)} ${run.targetSymbol}`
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
      return <CheckCircle2 className={`${cls} text-emerald-600`} aria-label="Done" />;
    case "failed":
      return <XCircle className={`${cls} text-rose-600`} aria-label="Failed" />;
    case "skipped":
    case "declined":
      return <Ban className={`${cls} text-amber-600`} aria-label="Skipped" />;
    case "unconfirmed":
      return <AlertCircle className={`${cls} text-amber-600`} aria-label="Not confirmed" />;
    case "preparing":
    case "approve":
    case "confirming":
      return <Loader2 className={`${cls} animate-spin text-emerald-600`} aria-label="In progress" />;
    default:
      return <CircleDashed className={`${cls} text-zinc-300`} aria-label="Not started" />;
  }
}
