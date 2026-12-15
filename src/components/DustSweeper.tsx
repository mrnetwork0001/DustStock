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
import {
  executeSwap,
  requestSwap,
  sendSignedBatch,
  signBatch,
  solscanTxUrl,
  type ExecuteResult,
} from "./swap";
import { planSplit } from "./sweep-plan";
import { assetNameInSentence, assetTitle } from "./asset-names";
import { AnimatedNumber, type NumberMemory } from "./app/AnimatedNumber";
import { Crossfade } from "./app/Crossfade";
import { ShareSweep } from "./app/ShareSweep";
import { SevenDayWhatIf, WalletHealth } from "./app/SweepInsights";
import { SweepReceipt } from "./app/SweepReceipt";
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
  /**
   * Told the outcome once a real sweep has finished with at least one coin converted,
   * and null again when that result leaves the screen (dismissed, new sweep, wallet change).
   */
  onSweepResult?: (result: SweepResult | null) => void;
}

/** One holding's share of a finished sweep. */
export interface SweepResultHolding {
  /** Token symbol, e.g. "SPYx" */
  symbol: string;
  /** Full token name, e.g. "S&P 500 xStock" */
  name: string;
  /** Amount received as a wallet shows it (this holding's own decimals and display scaling) */
  received: number;
  /** `received` at CoinGecko's price when the sweep started; null when that price was unavailable */
  receivedUsd: number | null;
  /** How many coins were converted into this holding */
  coinCount: number;
}

/** What a finished sweep actually did. Only confirmed trades are counted. */
export interface SweepResult {
  /** One entry per holding that received something, first holding first */
  holdings: SweepResultHolding[];
  /** Transaction signatures of the confirmed trades, in the order they were sent */
  signatures: string[];
  /** Total coins converted */
  coinCount: number;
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
  /** Index into SweepRun.holdings: the holding this coin is converted into */
  holding: number;
}

/** A holding coins are converted into during one sweep, as it was when the sweep started. */
interface SweepRunHolding {
  symbol: string;
  name: string;
  decimals: number;
  /** Wallet display scaling for this token (1 when none/unknown) */
  multiplier: number;
  /** CoinGecko price per displayed token when the sweep started; null = unavailable */
  priceUsd: number | null;
}

/** Split only: what is headed into each holding, from the coins' CoinGecko values. */
interface SplitSummary {
  firstUsd: number;
  secondUsd: number;
  firstCount: number;
  secondCount: number;
  /** Coins without a price today (they are in the first holding and add nothing to the dollars) */
  unpriced: number;
  /** The first holding's real share in percent; null when no coin has a known value */
  firstPct: number | null;
}

interface SweepRun {
  /**
   * Split only: the plan (0 = first holding, 1 = second) as it was at the click that started
   * this sweep. It does not change while the sweep runs, whatever happens to the coin list.
   */
  slots: Map<string, 0 | 1>;
  /** Split only: the split shown at that click, for display while the sweep runs */
  split: SplitSummary | null;
  /** One entry for a normal sweep, two when the sweep is split */
  holdings: SweepRunHolding[];
  steps: SweepStep[];
  /** True when the wallet was asked once for all the trades together */
  batch: boolean;
  finished: boolean;
  stoppedBy: "declined" | "user" | null;
}

interface DemoPreview {
  count: number;
  /** One entry per holding. total is null when no live preview amount could be fetched */
  parts: { symbol: string; total: number | null }[];
}

/** How the first holding's share can be set when a sweep is split. */
const SPLIT_CHOICES: { ratioFirst: number; label: string }[] = [
  { ratioFirst: 0.5, label: "50 / 50" },
  { ratioFirst: 0.7, label: "70 / 30" },
  { ratioFirst: 0.3, label: "30 / 70" },
];

/** The plain name shown for a holding on its tile or chip, e.g. "S&P 500". */
function holdingLabel(asset: StockMarketItem): string {
  return assetTitle(asset.symbol, asset.name);
}

/** The same holding named inside a sentence, e.g. "into the S&P 500". */
function holdingInSentence(asset: StockMarketItem): string {
  return assetNameInSentence(asset.symbol, asset.name);
}

/** Amount received per holding, each with its own decimals and display scaling. */
function receivedByHolding(run: SweepRun) {
  return run.holdings.map((h, index) => {
    let received = 0;
    let coinCount = 0;
    for (const s of run.steps) {
      if (s.holding !== index || s.status !== "done") continue;
      coinCount += 1;
      const n = s.outAmount ? rawToNumber(s.outAmount, h.decimals) : null;
      if (n != null) received += n * h.multiplier;
    }
    return { holding: h, received, coinCount };
  });
}

/** The outcome of a finished sweep, or null while it is running or when nothing was converted. */
function summarizeSweep(run: SweepRun | null): SweepResult | null {
  if (!run || !run.finished) return null;
  const done = run.steps.filter((s) => s.status === "done");
  if (done.length === 0) return null;
  return {
    holdings: receivedByHolding(run)
      .filter((r) => r.coinCount > 0)
      .map((r) => ({
        symbol: r.holding.symbol,
        name: r.holding.name,
        received: r.received,
        receivedUsd:
          r.holding.priceUsd != null ? r.received * r.holding.priceUsd : null,
        coinCount: r.coinCount,
      })),
    signatures: done.flatMap((s) => (s.signature ? [s.signature] : [])),
    coinCount: done.length,
  };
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
  onSweepResult,
}: DustSweeperProps) {
  const { publicKey, sendTransaction, signAllTransactions } = useWallet();
  const { connection } = useConnection();
  const { setVisible: openWalletModal } = useWalletModal();

  const [dust, setDust] = useState<DustResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [autoDeselected, setAutoDeselected] = useState<string[]>([]);
  const [targetSymbol, setTargetSymbol] = useState<string | null>(null);
  /** Split the sweep between two holdings (off by default: one holding, as always) */
  const [splitOn, setSplitOn] = useState(false);
  /** Off by default: one wallet request that covers every coin, instead of one request per coin. */
  const [approveOnce, setApproveOnce] = useState(false);
  const [secondSymbol, setSecondSymbol] = useState<string | null>(null);
  /** The share asked for the first holding when split; the real share depends on the coins */
  const [ratioFirst, setRatioFirst] = useState(0.5);
  /**
   * Split only: the holding (0 = first, 1 = second) each coin was last planned into. Lets an
   * unticked coin's row keep explaining itself against the holding it was unticked for.
   */
  const [lastSlots, setLastSlots] = useState<Map<string, 0 | 1>>(() => new Map());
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
  /**
   * Poor-value trades the user has knowingly accepted, as quote keys (coin + amount + holding).
   *
   * INVARIANT: a ticked coin whose preview keeps less than MIN_VALUE_KEPT of its value against
   * the holding it is CURRENTLY assigned to is unticked automatically, unless its key for that
   * exact holding is in this set. A key gets in here in one place only: `toggle`, when the user
   * ticks the coin by hand while its row is showing the poor-value warning for that same coin
   * and holding. All of a coin's keys are removed as soon as it stops being ticked for any
   * reason (unticked by hand, "Select none", unticked automatically), so nothing that re-ticks
   * a coin on the user's behalf (changing holding, split or share; a rescan) can carry an old
   * acceptance along. Automatic steps only ever untick, so this cannot go round in circles.
   */
  const lowAccepted = useRef(new Set<string>());
  /** Coins confirmed sold in this session - never auto-ticked if a lagging scan still lists them. */
  const recentlySold = useRef(new Set<string>());
  const rescanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Display only: the last previewed amount shown, so the count-up runs between real values. */
  const amountMemory = useRef<NumberMemory | null>(null);
  const amountMemory2 = useRef<NumberMemory | null>(null);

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
    lowAccepted.current.clear();
    setLastSlots(new Map());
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
  const core = useMemo(() => tokens.filter((t) => t.status === "core"), [tokens]);
  const coreCount = core.length;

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
  /** The second holding. null whenever the sweep is not split, so `second != null` means "split". */
  const second = useMemo(() => {
    if (!splitOn || !target) return null;
    // Always a different token from the first holding.
    const others = assets.filter((a) => a.mint !== target.mint);
    return (
      others.find((a) => a.symbol === secondSymbol) ??
      others.find((a) => a.category === "Commodity") ??
      others.find((a) => a.symbol === "SPYx") ??
      others[0] ??
      null
    );
  }, [assets, splitOn, secondSymbol, target]);
  const isSplit = second != null;

  const selectedTokens = useMemo(
    () => sweepable.filter((t) => selected.includes(t.mint)),
    [sweepable, selected]
  );
  const selectedKey = selectedTokens.map((t) => t.mint).join(",");

  // Which holding each ticked coin goes into. The plan depends ONLY on the ticked coins, their
  // CoinGecko values and the chosen share - never on trade previews or time - so a preview
  // arriving cannot move coins around. When a coin is unticked (by hand or automatically) the
  // rest are planned again; automatic unticking only ever removes coins and every preview is
  // remembered per coin and holding, so this settles after a bounded number of steps.
  const liveSlots = useMemo(() => {
    const slots = new Map<string, 0 | 1>();
    if (!isSplit) return slots;
    const plan = planSplit(
      selectedTokens.map((t) => ({
        mint: t.mint,
        valueUsd: t.priceUsd != null ? t.valueUsd : null,
      })),
      ratioFirst
    );
    for (const m of plan.first) slots.set(m, 0);
    for (const m of plan.second) slots.set(m, 1);
    return slots;
  }, [isSplit, selectedTokens, ratioFirst]);
  // While a sweep runs the plan is the one captured in the run at the click: sold coins leave
  // the list, but the coins still waiting keep the holding they were shown with (and that
  // their trade is built for).
  const slots = sweeping && run ? run.slots : liveSlots;
  // Remember where each ticked coin is headed, for when it is unticked.
  useEffect(() => {
    if (sweeping || liveSlots.size === 0) return;
    setLastSlots((prev) => {
      let changed = false;
      for (const [m, slot] of liveSlots) {
        if (prev.get(m) !== slot) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      const next = new Map(prev);
      for (const [m, slot] of liveSlots) next.set(m, slot);
      return next;
    });
  }, [liveSlots, sweeping]);

  /** The holding a coin is (or, for an unticked coin, was last) headed for. */
  function holdingOf(token: ScannedDustToken): StockMarketItem | null {
    if (!target) return null;
    if (!second) return target;
    const slot = slots.get(token.mint) ?? lastSlots.get(token.mint) ?? 0;
    return slot === 1 ? second : target;
  }

  /** Every ticked coin with the holding it will be converted into. */
  const assigned = useMemo(
    () => {
      if (!target) return [];
      return selectedTokens.map((token) => ({
        token,
        holding: second && slots.get(token.mint) === 1 ? second : target,
      }));
    },
    [selectedTokens, target, second, slots]
  );
  /** Changes whenever any ticked coin's destination changes. */
  const assignKey = assigned
    .map((a) => `${a.token.mint}>${a.holding.mint}`)
    .join(",");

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
    const holding = holdingOf(token);
    if (!holding) return { status: "loading" };
    return quotes[quoteKey(token, holding.mint)] ?? { status: "loading" };
  }

  const preview = useMemo(() => {
    // One running total per holding: amounts of different tokens are never added together.
    const parts: {
      asset: StockMarketItem;
      /** Token units as traded (before any wallet display scaling) */
      total: number;
      /** Dollars at CoinGecko's price; only meaningful when asset.priceUsd is known */
      totalUsd: number;
      /** Coins with a live preview */
      ok: number;
      /** Coins headed for this holding */
      count: number;
    }[] = [];
    const partFor = (asset: StockMarketItem) => {
      let part = parts.find((p) => p.asset.mint === asset.mint);
      if (!part) {
        part = { asset, total: 0, totalUsd: 0, ok: 0, count: 0 };
        parts.push(part);
      }
      return part;
    };
    let ok = 0;
    let pending = 0;
    let errors = 0;
    /** Exactly the coins a sweep started now would send, each with its holding and preview. */
    const sendable: {
      token: ScannedDustToken;
      holding: StockMarketItem;
      outAmount: string;
    }[] = [];
    const now = Date.now();
    if (target) partFor(target);
    if (second) partFor(second);
    for (const { token: t, holding } of assigned) {
      const part = partFor(holding);
      part.count += 1;
      const stored = quotes[quoteKey(t, holding.mint)] ?? { status: "loading" };
      // A preview older than QUOTE_MAX_AGE_MS is not shown or acted on: it counts as still
      // being checked until its refresh arrives (which then lands as ok, an error or a
      // can't-trade answer - never stuck). Not applied while a sweep runs: previews are
      // not refreshed then, and nothing can be started from them.
      const q: QuoteState =
        stored.status === "ok" && !sweeping && now - stored.at > QUOTE_MAX_AGE_MS
          ? { status: "loading" }
          : stored;
      if (q.status === "ok") {
        const n = rawToNumber(q.outAmount, holding.decimals);
        if (n != null) {
          part.total += n;
          if (holding.priceUsd != null) {
            part.totalUsd +=
              n * (holding.uiAmountMultiplier ?? 1) * holding.priceUsd;
          }
          part.ok += 1;
          ok += 1;
          sendable.push({ token: t, holding, outAmount: q.outAmount });
        } else {
          errors += 1;
        }
      } else if (q.status === "loading") {
        pending += 1;
      } else if (q.status === "error") {
        errors += 1;
      }
    }
    // Holdings that would actually receive something, first holding first.
    const receiving = parts.filter((p) => p.ok > 0);
    const usdKnown = second
      ? receiving.every((p) => p.asset.priceUsd != null)
      : target != null && target.priceUsd != null;
    return {
      parts,
      receiving,
      sendable,
      /**
       * What everything received is worth at CoinGecko's prices; null when the price of any
       * holding involved is unavailable.
       */
      totalUsd: usdKnown
        ? receiving.reduce((sum, p) => sum + p.totalUsd, 0)
        : null,
      ok,
      pending,
      errors,
    };
    // tick: re-read the clock so previews that have gone stale are noticed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assigned, quotes, target, second, sweeping, tick]);

  /**
   * Split only: the dollars really headed into each holding, from the coins' CoinGecko values.
   * Once the previews are in it covers exactly the coins the button would send (the same list
   * `runSweep` uses); while they are still being checked it covers every ticked coin.
   */
  const splitInfo = useMemo((): SplitSummary | null => {
    if (!target || !second) return null;
    let firstUsd = 0;
    let secondUsd = 0;
    let firstCount = 0;
    let secondCount = 0;
    let unpriced = 0;
    const counted =
      preview.pending === 0 && preview.ok > 0 ? preview.sendable : assigned;
    for (const { token, holding } of counted) {
      const value = token.priceUsd != null ? token.valueUsd : null;
      if (value == null) unpriced += 1;
      if (holding.mint === second.mint) {
        secondCount += 1;
        secondUsd += value ?? 0;
      } else {
        firstCount += 1;
        firstUsd += value ?? 0;
      }
    }
    const known = firstUsd + secondUsd;
    let firstPct = known > 0 ? Math.round((firstUsd / known) * 100) : null;
    // Never print "100 / 0" while both holdings really get something.
    if (firstPct != null && firstUsd > 0 && secondUsd > 0) {
      firstPct = Math.min(99, Math.max(1, firstPct));
    }
    return { firstUsd, secondUsd, firstCount, secondCount, unpriced, firstPct };
  }, [assigned, preview, target, second]);

  /* ------------------------------------------------ live preview quotes */

  useEffect(() => {
    if (sweeping || assigned.length === 0) return;
    // Each coin is previewed against the holding it is assigned to, and nothing else.
    const wanted = assigned.map(({ token, holding }) => ({
      token,
      outputMint: holding.mint,
      key: quoteKey(token, holding.mint),
    }));
    const timer = setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      const need = wanted.filter(({ key }) => {
        if (inflight.current.has(key)) return false;
        const q = quotesRef.current[key];
        // Missing, or a preview that has gone stale.
        return !q || (q.status === "ok" && now - q.at > QUOTE_MAX_AGE_MS);
      });
      if (need.length === 0) return;
      for (const { key } of need) inflight.current.add(key);
      setQuotes((prev) => {
        const next = { ...prev };
        for (const { key } of need) {
          if (!next[key]) next[key] = { status: "loading" };
        }
        return next;
      });
      // In-flight requests are never cancelled: each result is stored under a key that
      // fully identifies it (token + amount + target), so a late answer is still correct.
      let cursor = 0;
      const worker = async () => {
        while (cursor < need.length) {
          const { token, outputMint, key } = need[cursor++];
          const res = await requestSwap({
            inputMint: token.mint,
            outputMint,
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
    // assignKey stands in for assigned (the ticked coins and where each one goes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignKey, sweeping, quotes, tick, preview.pending]);

  // Coins that can't be traded into the chosen asset - or that would sell for much less than
  // they're worth - are unticked automatically. Poor-value coins can be ticked again by hand.
  useEffect(() => {
    // Each coin is judged against the holding it is assigned to. Unticking only ever removes
    // coins, so even though the rest are then planned again this cannot go round in circles.
    if (!target || sweeping) return;
    const remove: string[] = [];
    for (const { token: t, holding } of assigned) {
      const key = quoteKey(t, holding.mint);
      const q = quotes[key];
      if (!q) continue;
      if (q.status === "noroute" || q.status === "impact") {
        remove.push(t.mint);
      } else if (assessQuote(t, q, holding).low && !lowAccepted.current.has(key)) {
        // Poor value against the holding it is assigned to, and not knowingly accepted
        // by the user for this exact coin and holding (see lowAccepted).
        remove.push(t.mint);
      }
    }
    if (remove.length === 0) return;
    forgetAccepted(remove);
    setSelected((prev) => prev.filter((m) => !remove.includes(m)));
    setAutoDeselected((prev) => Array.from(new Set([...prev, ...remove])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes, assignKey, target, second, sweeping]);

  // A demo preview only describes the selection (and the split) it was made for.
  useEffect(() => {
    setDemoPreview(null);
  }, [selectedKey, assignKey, splitOn, ratioFirst]);

  /* ------------------------------------------------------------ actions */

  function isBlocked(token: ScannedDustToken) {
    const s = quoteFor(token).status;
    return s === "noroute" || s === "impact";
  }
  function isLow(token: ScannedDustToken) {
    return assessQuote(token, quoteFor(token), holdingOf(token)).low;
  }

  // Backstop for the lowAccepted invariant: whatever changed the ticks (a rescan, a sold coin,
  // anything added later), an acceptance never outlives its coin being ticked.
  useEffect(() => {
    for (const key of Array.from(lowAccepted.current)) {
      if (!selected.some((m) => key.startsWith(`${m}:`))) lowAccepted.current.delete(key);
    }
  }, [selected]);

  /** A coin that stops being ticked loses any poor-value acceptance (see lowAccepted). */
  function forgetAccepted(mints: string[]) {
    for (const key of Array.from(lowAccepted.current)) {
      if (mints.some((m) => key.startsWith(`${m}:`))) lowAccepted.current.delete(key);
    }
  }

  function toggle(mint: string) {
    if (selected.includes(mint)) {
      forgetAccepted([mint]);
      setSelected((prev) => prev.filter((m) => m !== mint));
      return;
    }
    // Ticking a coin while its row shows the poor-value warning is the user's own decision
    // for that coin and that holding - the only way a poor-value coin stays ticked.
    const token = sweepable.find((t) => t.mint === mint);
    const holding = token ? holdingOf(token) : null;
    if (token && holding && assessQuote(token, quoteFor(token), holding).low) {
      lowAccepted.current.add(quoteKey(token, holding.mint));
    }
    setSelected((prev) => (prev.includes(mint) ? prev : [...prev, mint]));
  }

  function selectNone() {
    lowAccepted.current.clear();
    setSelected([]);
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

  /**
   * Coins unticked because of the previous choice get another chance with the new one.
   * A coin that comes back is judged afresh against whatever holding it is now assigned to:
   * it carries no poor-value acceptance (that was dropped when it was unticked).
   */
  function readmitAutoDeselected() {
    if (autoDeselected.length === 0) return;
    const stillThere = new Set(sweepable.map((t) => t.mint));
    const back = autoDeselected.filter((m) => stillThere.has(m));
    setSelected((prev) => Array.from(new Set([...prev, ...back])));
    setAutoDeselected([]);
  }

  // None of the choices below can change while a sweep is running: the controls sit in a
  // disabled fieldset, and each function also refuses on its own.

  function chooseTarget(symbol: string) {
    if (sweeping) return;
    if (symbol === target?.symbol) return;
    // Picking the second holding as the first one swaps the two, so they always differ.
    if (second && target && symbol === second.symbol) setSecondSymbol(target.symbol);
    setTargetSymbol(symbol);
    readmitAutoDeselected();
  }

  function toggleSplit() {
    if (sweeping) return;
    setSplitOn((on) => !on);
    setLastSlots(new Map());
    readmitAutoDeselected();
  }

  function chooseSecond(symbol: string) {
    if (sweeping || !second) return;
    if (symbol === target?.symbol || symbol === second.symbol) return;
    setSecondSymbol(symbol);
    readmitAutoDeselected();
  }

  function chooseRatio(next: number) {
    if (sweeping || !second || next === ratioFirst) return;
    setRatioFirst(next);
    readmitAutoDeselected();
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
    // One line per holding that coins are headed for; never a sum across different tokens.
    // Only coins with a live preview count, the same ones a real sweep would send.
    const parts = preview.receiving.map((p) => ({
      symbol: p.asset.symbol,
      total: p.total * (p.asset.uiAmountMultiplier ?? 1),
    }));
    if (parts.length === 0) return;
    setDemoPreview({ count: preview.ok, parts });
  }

  async function runSweep() {
    if (demoMode) return; // the demo never sends anything
    if (!publicKey || !target || sweeping || submittingRef.current) return;

    // Only coins with a live preview are sent, so every trade can be checked against it.
    // Each coin carries the holding it was previewed for; that same holding is used for its
    // trade, its price check and its receipt line.
    const list: {
      token: ScannedDustToken;
      holding: StockMarketItem;
      previewOut: number;
    }[] = [];
    // preview.sendable is the very list the screen's amounts, split line and button count
    // were computed from (live, readable, not stale previews only).
    if (preview.pending > 0) return;
    const ready = preview.sendable.map(({ token, holding, outAmount }) => ({
      token,
      holding,
      previewOut: Number(outAmount),
    }));
    if (second) {
      // Split: take turns between the two holdings, so stopping early or declining part-way
      // leaves what was converted as close to the plan as it can be.
      const firsts = ready.filter((item) => item.holding.mint !== second.mint);
      const seconds = ready.filter((item) => item.holding.mint === second.mint);
      for (let i = 0; i < Math.max(firsts.length, seconds.length); i++) {
        if (i < firsts.length) list.push(firsts[i]);
        if (i < seconds.length) list.push(seconds[i]);
      }
    } else {
      list.push(...ready);
    }
    if (list.length === 0) return;
    // The holdings this sweep really uses, first holding first (one unless it is split).
    const sweepHoldings = [target, ...(second ? [second] : [])].filter((h) =>
      list.some((item) => item.holding.mint === h.mint)
    );

    // One wallet request for every coin, only when asked for and the wallet can do it.
    const batch = approveOnce && !!signAllTransactions && list.length > 1;

    submittingRef.current = true;
    const myRun = ++runIdRef.current;
    const user = publicKey.toBase58();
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
      // The plan and split shown at the moment of the click stand for the whole sweep.
      slots,
      split: splitInfo,
      holdings: sweepHoldings.map((h) => ({
        symbol: h.symbol,
        name: h.name,
        decimals: h.decimals,
        multiplier: h.uiAmountMultiplier ?? 1,
        priceUsd: h.priceUsd,
      })),
      steps: list.map(({ token: t, holding }) => ({
        mint: t.mint,
        symbol: t.symbol,
        imageUrl: t.imageUrl,
        status: "waiting",
        holding: sweepHoldings.findIndex((h) => h.mint === holding.mint),
      })),
      batch,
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

    /** Record how one sent trade ended (anything except a refusal in the wallet). */
    const settle = (i: number, result: ExecuteResult, outAmount: string) => {
      if (!stillValid()) return;
      const { token } = list[i];
      if (result.status === "confirmed") {
        update(i, { status: "done", signature: result.signature, outAmount });
        // Take the sold coin off the list straight away rather than waiting for the rescan.
        recentlySold.current.add(token.mint);
        setDust((d) =>
          d ? { ...d, tokens: d.tokens.filter((x) => x.mint !== token.mint) } : d
        );
        setSelected((prev) => prev.filter((m) => m !== token.mint));
      } else if (result.status === "unconfirmed") {
        update(i, { status: "unconfirmed", signature: result.signature, message: result.message });
      } else if (result.status === "failed") {
        update(i, { status: "failed", signature: result.signature, message: result.message });
      }
    };

    let stoppedBy: SweepRun["stoppedBy"] = null;
    /** Batch only: trades that are prepared and checked, waiting for the one approval. */
    let prepared: { i: number; transaction: string; outAmount: string; via: string[] }[] = [];

    try {
      for (let i = 0; i < list.length; i++) {
        if (!stillValid()) return;
        if (stopRef.current) {
          leaveRest(i);
          stoppedBy = "user";
          break;
        }
        const { token, holding, previewOut } = list[i];
        update(i, { status: "preparing" });

        const built = await requestSwap({
          inputMint: token.mint,
          outputMint: holding.mint,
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
            [quoteKey(token, holding.mint)]: {
              status: "ok",
              outAmount: built.data.quote.outAmount,
              at: Date.now(),
            },
          }));
          continue;
        }

        if (batch) {
          if (!built.data.swapTransaction) {
            update(i, { status: "failed", message: "We couldn't prepare this trade. Please try again." });
            continue;
          }
          prepared.push({
            i,
            transaction: built.data.swapTransaction,
            outAmount: built.data.quote.outAmount,
            via: built.data.quote.viaMints ?? [],
          });
          update(i, { status: "waiting" });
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
          settle(i, result, built.data.quote.outAmount);
        } else if (result.status === "rejected") {
          update(i, {
            status: "declined",
            message: "Your wallet did not approve this one, so nothing was sent.",
          });
          leaveRest(i + 1);
          stoppedBy = "declined";
          break;
        } else {
          // Unconfirmed or failed is not a reason to stop: carry on with the next coin.
          settle(i, result, built.data.quote.outAmount);
        }
      }

      if (batch && signAllTransactions && prepared.length > 0) {
        if (!stillValid()) return;
        if (stoppedBy === "user" || stopRef.current) {
          stoppedBy = "user";
          for (const p of prepared) {
            update(p.i, { status: "notstarted", message: "Not started - left untouched." });
          }
        } else {
          // A trade can pass through another coin of this same sweep on its way. The wallet's
          // safety check expects that coin to still be there, so such a trade has to finish
          // before the coin itself is sold. Two trades that each pass through the other's coin
          // cannot share one approval: the later one waits for a sweep of its own.
          const ordered: typeof prepared = [];
          let rest = prepared;
          while (rest.length > 0) {
            const free = rest.filter(
              (p) => !rest.some((q) => q !== p && q.via.includes(list[p.i].token.mint))
            );
            if (free.length === 0) break;
            ordered.push(...free);
            rest = rest.filter((p) => !free.includes(p));
          }
          for (const p of rest) {
            update(p.i, {
              status: "skipped",
              message: "Left out of this approval - convert this one on its own.",
            });
          }
          prepared = ordered;
          for (const p of prepared) update(p.i, { status: "approve" });
          const signed: Awaited<ReturnType<typeof signBatch>> =
            prepared.length === 0
              ? { status: "signed", transactions: [] }
              : await signBatch(
            prepared.map((p) => p.transaction),
            signAllTransactions
          );
          if (!stillValid()) return;
          if (signed.status === "rejected") {
            stoppedBy = "declined";
            for (const p of prepared) {
              update(p.i, { status: "notstarted", message: "Not started - left untouched." });
            }
          } else if (signed.status === "failed") {
            for (const p of prepared) update(p.i, { status: "failed", message: signed.message });
          } else {
            await sendSignedBatch(
              signed.transactions,
              connection,
              (k, signature) => update(prepared[k].i, { status: "confirming", signature }),
              (k, result) => settle(prepared[k].i, result, prepared[k].outAmount)
            );
          }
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
    // Per holding, each with its own decimals and display scaling. Only holdings that got something.
    const received = receivedByHolding(run).filter((r) => r.coinCount > 0);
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

  /** The finished sweep in a plain shape, for a receipt. null until a sweep has converted something. */
  const sweepResult = useMemo(() => summarizeSweep(run), [run]);
  useEffect(() => {
    onSweepResult?.(sweepResult);
  }, [sweepResult, onSweepResult]);
  /** Display only: the date printed on a receipt, taken when the result (or demo preview) appeared. */
  const receiptDate = useMemo(
    () => (sweepResult || demoPreview ? new Date() : undefined),
    [sweepResult, demoPreview]
  );

  const stepperText = (() => {
    if (!run || !runSummary || run.finished) return null;
    if (run.batch) {
      const asking = run.steps.filter((x) => x.status === "approve").length;
      if (asking > 0) {
        return `Approve ${asking === 1 ? "the trade" : `all ${asking} trades`} in your wallet - it asks only once…`;
      }
      if (run.steps.some((x) => x.status === "confirming")) {
        return "Finishing your trades - this takes a few seconds…";
      }
    }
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
    // What the big preview number shows. A normal sweep always shows the chosen holding; a
    // split sweep shows one line per holding that would receive something.
    const previewParts = isSplit
      ? preview.receiving
      : preview.parts.slice(0, 1);
    const mainPart = previewParts[0] ?? null;
    const twoParts = previewParts.length > 1;
    const shownTotal = mainPart
      ? mainPart.total * (mainPart.asset.uiAmountMultiplier ?? 1)
      : 0;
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
            ? twoParts
              ? "ok-split"
              : "ok"
            : "none";
    // The symbols named on the button: the holdings that would really receive coins.
    const ctaParts = preview.parts.filter((p) =>
      previewReady && preview.ok > 0 ? p.ok > 0 : p.count > 0
    );
    const ctaSymbols =
      isSplit && ctaParts.length > 0
        ? ctaParts.map((p) => p.asset.symbol).join(" and ")
        : target
          ? target.symbol
          : null;
    const unpricedParts = previewParts.filter((p) => p.asset.priceUsd == null);
    // Visual only: the step and target logo shown in the progress lane.
    const activeStep =
      run && runSummary && !run.finished && runSummary.activeIndex >= 0
        ? run.steps[runSummary.activeIndex]
        : null;
    const activeHolding = activeStep && run ? run.holdings[activeStep.holding] : null;
    const runTarget = activeHolding
      ? assets.find((a) => a.symbol === activeHolding.symbol) ?? null
      : null;
    // Display only: the dollars headed into each holding, for the "past 6 days" line. A split
    // sweep reuses the per-holding totals of the current plan (splitInfo); a coin without a
    // price makes the total incomplete, so the value is null and the line is left out.
    // The split line. While a sweep runs it is the summary captured at the click, so it does
    // not shrink or change its story as coins are sold.
    const shownSplit = sweeping && run ? run.split : splitInfo;
    const splitCoins = shownSplit ? shownSplit.firstCount + shownSplit.secondCount : 0;
    const whatIfParts =
      !target || count === 0
        ? []
        : second && splitInfo
          ? [
              { asset: target, usd: splitInfo.firstUsd, n: splitInfo.firstCount },
              { asset: second, usd: splitInfo.secondUsd, n: splitInfo.secondCount },
            ]
              .filter((p) => p.n > 0)
              .map((p) => ({
                name: holdingInSentence(p.asset),
                valueUsd: splitInfo.unpriced > 0 ? null : p.usd,
                sparkline: p.asset.sparkline,
              }))
          : [
              {
                name: holdingInSentence(target),
                valueUsd: selectedAllPriced ? selectedValueUsd : null,
                sparkline: target.sparkline,
              },
            ];
    // Display only: receipt lines. Dollar values are the amount received at CoinGecko's price
    // for that holding, or null when that price is unavailable.
    const receiptHoldings = sweepResult
      ? sweepResult.holdings.map((h) => ({
          symbol: h.symbol,
          name: assetNameInSentence(h.symbol, h.name),
          amount: h.received,
          valueUsd: h.receivedUsd,
          iconUrl: assets.find((a) => a.symbol === h.symbol)?.iconUrl,
        }))
      : [];
    const demoReceiptHoldings = demoPreview
      ? demoPreview.parts.map((part) => {
          const asset = assets.find((a) => a.symbol === part.symbol);
          return {
            symbol: part.symbol,
            name: assetNameInSentence(part.symbol, asset?.name),
            amount: part.total,
            valueUsd:
              part.total != null && asset?.priceUsd != null
                ? part.total * asset.priceUsd
                : null,
            iconUrl: asset?.iconUrl,
          };
        })
      : [];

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

        <WalletHealth
          className="mt-6"
          total={tokens.length}
          sweepable={sweepable.length}
          sweepableUsd={dust.pricingAvailable ? dust.summary.sweepableTotalUsd : null}
          dead={dead.length}
          core={coreCount}
        />

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-5">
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
                  onClick={() => (allSelected ? selectNone() : selectAll())}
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
                  const rowHolding = holdingOf(t);
                  const blocked = q.status === "noroute" || q.status === "impact";
                  const value = assessQuote(t, q, rowHolding);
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
                                {rowHolding ? ` for ${rowHolding.symbol}` : ""} right now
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
                          {isSplit && checked && rowHolding && (
                            <div
                              key={rowHolding.symbol}
                              className="ds-fade-in mt-1 flex items-center gap-1.5 text-[11px] leading-snug text-mute"
                            >
                              <TokenLogo
                                src={rowHolding.iconUrl}
                                symbol={rowHolding.symbol}
                                size={14}
                                accentColor={rowHolding.accentColor}
                              />
                              <span>
                                Goes into{" "}
                                <span className="font-semibold text-bone">
                                  {holdingInSentence(rowHolding)}
                                </span>
                              </span>
                            </div>
                          )}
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
              <details className="group rounded-[var(--radius-tile)] border border-line">
                <summary className="flex min-h-11 list-none items-center justify-between gap-2 rounded-[var(--radius-tile)] px-4 py-2.5 text-xs font-semibold text-mute [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-lime" />
                    Your main holdings, left untouched ({coreCount})
                  </span>
                  <ChevronDown
                    className="h-4 w-4 text-faint transition group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <ul className="divide-y divide-line border-t border-line px-4">
                  {core.map((t) => (
                    <li key={t.mint} className="rise-in flex items-center gap-3 py-2.5">
                      <TokenLogo src={t.imageUrl} symbol={t.symbol} size={28} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-bone">
                          {t.symbol}{" "}
                          <span className="font-normal text-faint">{t.name}</span>
                        </div>
                        <div className="text-xs text-faint">
                          {t.statusReason || "A larger holding, not dust. Left alone."}
                        </div>
                      </div>
                      <div className="num shrink-0 text-right text-xs text-mute">
                        {t.priceUsd != null ? formatUsd(t.valueUsd) : "-"}
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-line px-4 py-2.5 text-xs leading-relaxed text-faint">
                  The sweeper never touches these. Only small leftovers can be
                  converted here.
                </p>
              </details>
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
                        {/* A price with almost no buyers behind it is not money you could get. */}
                        {t.priceUsd != null && t.valueUsd >= 0.5 && (
                          <div className="font-sans text-[11px] text-faint">on paper only</div>
                        )}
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
                            {holdingLabel(asset)}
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

              {/* split between two holdings (off by default) */}
              {target && assets.length > 1 && (
                <div className="mt-4 border-t border-line pt-3">
                  <label className="-mx-1 flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-1 text-sm text-bone has-[:disabled]:cursor-not-allowed has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-lime">
                    <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                      <input
                        type="checkbox"
                        checked={splitOn}
                        onChange={toggleSplit}
                        className="peer absolute inset-0 h-5 w-5 cursor-[inherit] appearance-none rounded-md border border-faint bg-ink transition-colors checked:border-lime checked:bg-lime disabled:border-line focus-visible:outline-none!"
                      />
                      <CheckMark className="ds-tick pointer-events-none relative h-3.5 w-3.5 text-ink" />
                    </span>
                    <span>Split between two</span>
                  </label>

                  {second && (
                    <div className="ds-open mt-3 space-y-4">
                      <div>
                        <p className="label-mono">And into</p>
                        <div
                          role="radiogroup"
                          aria-label="Second thing to convert into"
                          className="mt-2 flex flex-wrap gap-2"
                        >
                          {assets
                            .filter((a) => a.mint !== target.mint)
                            .map((asset) => {
                              const active = asset.symbol === second.symbol;
                              return (
                                <button
                                  key={asset.symbol}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  onClick={() => chooseSecond(asset.symbol)}
                                  className={`ds-press inline-flex min-h-10 min-w-0 items-center gap-2 rounded-[var(--radius-tile)] border px-2.5 py-1.5 text-xs font-bold text-bone disabled:cursor-not-allowed disabled:opacity-60 ${
                                    active
                                      ? "border-lime bg-panel-2 ring-2 ring-lime/30"
                                      : "border-line bg-panel hover:border-faint"
                                  }`}
                                >
                                  <TokenLogo
                                    src={asset.iconUrl}
                                    symbol={asset.symbol}
                                    size={20}
                                    accentColor={asset.accentColor}
                                  />
                                  <span className="min-w-0 text-left">
                                    <span className="block truncate">
                                      {holdingLabel(asset)}
                                    </span>
                                    <span className="num block truncate text-[11px] font-normal text-mute">
                                      {asset.symbol}
                                    </span>
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      </div>

                      <div>
                        <p className="label-mono">How much into each</p>
                        <div
                          role="radiogroup"
                          aria-label="How much into each"
                          className="mt-2 grid grid-cols-3 gap-2"
                        >
                          {SPLIT_CHOICES.map((choice) => {
                            const active = choice.ratioFirst === ratioFirst;
                            const firstPct = Math.round(choice.ratioFirst * 100);
                            return (
                              <button
                                key={choice.label}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                aria-label={`${firstPct}% ${holdingLabel(target)}, ${100 - firstPct}% ${holdingLabel(second)}`}
                                onClick={() => chooseRatio(choice.ratioFirst)}
                                className={`ds-press num min-h-10 rounded-[var(--radius-tile)] border px-2 text-xs text-bone disabled:cursor-not-allowed disabled:opacity-60 ${
                                  active
                                    ? "border-lime bg-panel-2 ring-2 ring-lime/30"
                                    : "border-line bg-panel hover:border-faint"
                                }`}
                              >
                                {choice.label}
                              </button>
                            );
                          })}
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-faint">
                          The first number is {holdingInSentence(target)}, the
                          second is {holdingInSentence(second)}.
                        </p>
                      </div>

                      {shownSplit && (
                        <p
                          aria-live="polite"
                          className="text-xs leading-relaxed text-mute"
                        >
                          {splitCoins === 0 ? (
                            "Tick two or more coins to split them."
                          ) : shownSplit.firstCount === 0 ||
                            shownSplit.secondCount === 0 ? (
                            (sweeping ? splitCoins : count) === 1 ? (
                              <>
                                One coin cannot be split, so it all goes into{" "}
                                {holdingInSentence(
                                  shownSplit.firstCount === 0 ? second : target
                                )}
                                .{sweeping ? "" : " Tick another coin to split."}
                              </>
                            ) : (
                              <>
                                Right now everything that can be converted
                                goes into{" "}
                                {holdingInSentence(
                                  shownSplit.firstCount === 0 ? second : target
                                )}
                                .
                              </>
                            )
                          ) : (
                            <>
                              <span className="text-bone">
                                About{" "}
                                <span className="num text-dust">
                                  {formatUsd(shownSplit.firstUsd)}
                                </span>{" "}
                                into {holdingInSentence(target)} and{" "}
                                <span className="num text-dust">
                                  {formatUsd(shownSplit.secondUsd)}
                                </span>{" "}
                                into {holdingInSentence(second)}.
                              </span>{" "}
                              Each coin goes in whole and is never cut in two
                              {shownSplit.firstPct != null
                                ? `, so the real split is ${shownSplit.firstPct} / ${
                                    100 - shownSplit.firstPct
                                  }.`
                                : "."}
                              {shownSplit.unpriced > 0
                                ? ` ${shownSplit.unpriced} ${
                                    shownSplit.unpriced === 1
                                      ? "coin has no price today, so it is"
                                      : "coins have no price today, so they are"
                                  } not counted here and ${
                                    shownSplit.unpriced === 1 ? "goes" : "go"
                                  } into ${holdingInSentence(target)}.`
                                : ""}
                            </>
                          )}
                        </p>
                      )}
                    </div>
                  )}
                </div>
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
                  ) : preview.ok > 0 && mainPart ? (
                    <>
                      <p className="label-mono">You&apos;ll get about</p>
                      {twoParts ? (
                        <ul className="mt-2.5 space-y-2.5">
                          {previewParts.map((part) => (
                            <li
                              key={part.asset.symbol}
                              className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-lime"
                            >
                              <TokenLogo
                                src={part.asset.iconUrl}
                                symbol={part.asset.symbol}
                                size={24}
                                accentColor={part.asset.accentColor}
                                className="self-center"
                              />
                              <AnimatedNumber
                                value={
                                  part.total *
                                  (part.asset.uiAmountMultiplier ?? 1)
                                }
                                format={formatAmount}
                                memory={
                                  part.asset.mint === target.mint
                                    ? amountMemory
                                    : amountMemory2
                                }
                                memoryKey={`${activeAddress}:${part.asset.symbol}`}
                                className="num text-[1.7rem] leading-none"
                              />{" "}
                              <span className="font-display text-xl italic leading-none">
                                {part.asset.symbol}
                              </span>
                              {part.asset.priceUsd != null && (
                                <span className="num text-xs text-mute">
                                  ≈ {formatUsd(part.totalUsd)}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-lime">
                          <TokenLogo
                            src={mainPart.asset.iconUrl}
                            symbol={mainPart.asset.symbol}
                            size={28}
                            accentColor={mainPart.asset.accentColor}
                            className="self-center"
                          />
                          <AnimatedNumber
                            value={shownTotal}
                            format={formatAmount}
                            memory={amountMemory}
                            memoryKey={`${activeAddress}:${mainPart.asset.symbol}`}
                            className="num text-4xl leading-none sm:text-[2.75rem]"
                          />{" "}
                          <span className="font-display text-2xl italic leading-none">
                            {mainPart.asset.symbol}
                          </span>
                        </p>
                      )}
                      {preview.totalUsd != null && (
                        <p className="num mt-2 text-sm text-mute">
                          ≈ {formatUsd(preview.totalUsd)}
                          {twoParts ? " in total" : ""}
                        </p>
                      )}
                      {preview.totalUsd == null && (
                        <p className="mt-2 text-xs leading-relaxed text-warn">
                          We can&apos;t show this in dollars right now because{" "}
                          {unpricedParts.length > 1
                            ? "some prices are"
                            : `${(unpricedParts[0] ?? mainPart).asset.symbol}'s price is`}{" "}
                          unavailable, so we can&apos;t compare it with what
                          your coins are worth.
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
                    can&apos;t be traded{isSplit ? "" : ` for ${target.symbol}`}{" "}
                    at a fair price right now, so we unticked{" "}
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

            {!sweeping && whatIfParts.length > 0 && (
              <SevenDayWhatIf
                parts={whatIfParts}
                className="mt-5"
              />
            )}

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
                      {ctaSymbols ? ` into ${ctaSymbols}` : ""}
                    </>
                  )}
                </button>
              )}
              {!demoMode && !sweeping && sendCount > 1 && (
                <div className="mt-3">
                  {signAllTransactions && (
                    <label className="-mx-1 flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-1 text-sm text-bone has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-lime">
                      <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                        <input
                          type="checkbox"
                          checked={approveOnce}
                          onChange={(e) => setApproveOnce(e.target.checked)}
                          className="peer absolute inset-0 h-5 w-5 cursor-[inherit] appearance-none rounded-md border border-faint bg-ink transition-colors checked:border-lime checked:bg-lime focus-visible:outline-none!"
                        />
                        <CheckMark className="ds-tick pointer-events-none relative h-3.5 w-3.5 text-ink" />
                      </span>
                      <span>Approve all at once</span>
                    </label>
                  )}
                  <p className="mt-1 text-xs leading-relaxed text-mute">
                    {approveOnce && signAllTransactions
                      ? `Your wallet will ask once and list all ${sendCount} trades. Each coin is still its own trade, and you see every one before you approve.`
                      : `Your wallet will ask you to approve each coin separately - ${sendCount} approvals.`}
                  </p>
                </div>
              )}

              {demoPreview && (
                <p
                  role="status"
                  className="ds-land mt-3 text-xs leading-relaxed text-mute"
                >
                  <strong className="font-semibold text-dust">Demo preview</strong>{" "}
                  is shown below. Nothing was sent.{" "}
                  <button
                    type="button"
                    onClick={() => {
                      onExitDemo();
                      openWalletModal(true);
                    }}
                    className="-my-3 py-3 font-semibold text-lime underline underline-offset-4"
                  >
                    Connect a wallet
                  </button>{" "}
                  to do it for real.
                </p>
              )}

              {target && !sweeping && (
                <ShareSweep
                  symbol={target.symbol}
                  name={holdingInSentence(target)}
                  className="mt-4 border-t border-line pt-4"
                />
              )}
            </div>
          </div>
        </div>

        {/* ------------------------------------- demo preview receipt */}
        {demoPreview && (
          <SweepReceipt
            className="mt-6"
            coinCount={Math.min(demoPreview.count, sendCount)}
            holdings={demoReceiptHoldings}
            signatures={[]}
            mode="demo"
            date={receiptDate}
          />
        )}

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
                        } into ${runSummary.received
                          .map(
                            (r) =>
                              `about ${formatAmount(r.received)} ${r.holding.symbol}`
                          )
                          .join(" and ")}.`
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
                runSummary.total > 1 &&
                !(
                  run.batch &&
                  run.steps.some((x) => x.status === "approve" || x.status === "confirming")
                ) && (
                  <button
                    type="button"
                    onClick={() => {
                      stopRef.current = true;
                    }}
                    className="btn-ghost btn-sm min-h-10"
                  >
                    {run.batch ? "Stop before approving" : "Stop after this one"}
                  </button>
                )
              )}
            </div>

            {run.finished && runSummary.received.length > 1 && (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {runSummary.received.map((r) => {
                  const asset = assets.find((a) => a.symbol === r.holding.symbol);
                  return (
                    <li
                      key={r.holding.symbol}
                      className="ds-land flex min-w-0 items-center gap-2.5 rounded-[var(--radius-tile)] border border-line px-3 py-2.5"
                    >
                      <TokenLogo
                        src={asset?.iconUrl}
                        symbol={r.holding.symbol}
                        size={26}
                        accentColor={asset?.accentColor}
                      />
                      <div className="min-w-0">
                        <div className="num truncate text-sm text-lime">
                          {formatAmount(r.received)} {r.holding.symbol}
                        </div>
                        <div className="num text-xs text-mute">
                          from {r.coinCount} {r.coinCount === 1 ? "coin" : "coins"}
                          {r.holding.priceUsd != null
                            ? ` · ≈ ${formatUsd(r.received * r.holding.priceUsd)}`
                            : ""}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {run.finished && run.stoppedBy && runSummary.untouched > 0 && (
              <p className="mt-2 text-xs leading-relaxed text-mute">
                {run.stoppedBy === "declined"
                  ? "Your wallet did not approve a request, so we stopped there."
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
                      symbol={activeHolding?.symbol ?? ""}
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
                        {run.holdings.length > 1 && run.holdings[s.holding] && (
                          <span className="ml-2 text-xs font-normal text-mute">
                            into {run.holdings[s.holding].symbol}
                          </span>
                        )}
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

            {sweepResult && (
              <SweepReceipt
                className="mt-5"
                coinCount={sweepResult.coinCount}
                holdings={receiptHoldings}
                signatures={sweepResult.signatures}
                mode="real"
                date={receiptDate}
              />
            )}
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
      // Each coin is shown in its own holding's units.
      const h = run.holdings[step.holding];
      const n =
        h && step.outAmount ? rawToNumber(step.outAmount, h.decimals) : null;
      return n != null && h
        ? `Done - about ${formatAmount(n * h.multiplier)} ${h.symbol}`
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
