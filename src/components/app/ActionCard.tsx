"use client";

/**
 * DustStock's own Blink card: shows one of this app's Solana Actions and runs it with the
 * connected wallet, so shared links work without any outside viewer.
 *
 * Flow (Solana Actions spec):
 *   GET  action URL                    -> card (icon, title, description, buttons)
 *   POST button href { account }       -> transaction + message (+ links.next)
 *   wallet signs and sends, we wait for Solana to confirm
 *   links.next "post"   -> POST { account, signature } -> next card (action or completed)
 *   links.next "inline" -> show the card it carries
 *   no next             -> show the message and a receipt link
 *
 * Every word and number about a trade on this card comes from the server's response.
 */
import { WalletNotice } from "./WalletNotice";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CoinGeckoAttribution } from "../Attribution";
import { executeTransaction, solscanTxUrl } from "../swap";
import {
  checkParameter,
  fetchAction,
  fillHref,
  requestNextAction,
  requestTransaction,
  resolveActionUrl,
  type ActionCardData,
  type ActionParameter,
  type LinkedAction,
} from "./action-client";
import "./action-card.css";

type Phase =
  | "loading"
  | "ready"
  /** asking the server to prepare the swap */
  | "preparing"
  /** the wallet is showing the request */
  | "approving"
  /** sent, waiting for Solana */
  | "confirming"
  /** asking the server for the next card of a chain */
  | "continuing";

type Tone = "info" | "good" | "warn" | "bad";

interface Status {
  tone: Tone;
  /** Our own line about where things stand. Never contains amounts. */
  text: string;
  /** The server's description of the transaction, word for word. */
  message?: string;
  /** Signature of a transaction the wallet sent, for the receipt link. */
  signature?: string;
  /** A chain callback that failed and can be asked again. */
  retry?: { href: string; signature: string };
}

const BUSY_TEXT: Partial<Record<Phase, string>> = {
  preparing: "Getting this ready. Nothing has been sent.",
  approving: "Check the request in your wallet, then approve it there.",
  confirming: "Sent. Waiting for Solana to confirm it, usually a few seconds.",
  continuing: "Checking that swap on Solana and looking for your next coin.",
};

/** Gives React one frame to draw the message before the wallet window takes over. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const done = setTimeout(resolve, 150);
    requestAnimationFrame(() => {
      clearTimeout(done);
      setTimeout(resolve, 0);
    });
  });
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value) || value.startsWith("/");
}

export function ActionCard({
  actionPath,
  siteOrigins,
  className = "",
}: {
  /** Same-origin path of the Action, e.g. "/api/actions/stock/NVDAx" */
  actionPath: string;
  /** Other addresses of this same site (its public URL). Links to them are called on this origin. */
  siteOrigins?: readonly string[];
  className?: string;
}) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const account = publicKey ? publicKey.toBase58() : null;
  const formId = useId();

  const [card, setCard] = useState<ActionCardData | null>(null);
  /** URL the current card came from: relative hrefs on it are resolved against this. */
  const [baseUrl, setBaseUrl] = useState(actionPath);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [status, setStatus] = useState<Status | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [iconFailed, setIconFailed] = useState(false);

  /** Every flow gets a number. A wallet change or reset bumps it, and stale flows stop quietly. */
  const run = useRef(0);
  /** Set synchronously on press, so a double tap can't start two requests. */
  const busy = useRef(false);
  const firstCard = useRef<ActionCardData | null>(null);
  const previousAccount = useRef<string | null>(account);
  const sites = useRef(siteOrigins ?? []);
  sites.current = siteOrigins ?? [];

  const working = phase !== "ready";

  /* ---------------------------------------------------------------- load */

  const load = useCallback(async () => {
    const mine = ++run.current;
    busy.current = false;
    setPhase("loading");
    setLoadError(null);
    setStatus(null);
    setCard(null);
    const res = await fetchAction(actionPath);
    if (mine !== run.current) return;
    if (!res.ok) {
      setLoadError(res.message);
      return;
    }
    firstCard.current = res.data;
    setCard(res.data);
    setBaseUrl(actionPath);
    setValues({});
    setFieldErrors({});
    setPhase("ready");
  }, [actionPath]);

  useEffect(() => {
    void load();
    return () => {
      run.current++;
    };
  }, [load]);

  /** Back to the first card, dropping whatever was in flight. */
  const reset = useCallback((note?: Status) => {
    run.current++;
    busy.current = false;
    setStatus(note ?? null);
    setValues({});
    setFieldErrors({});
    setBaseUrl(actionPath);
    if (firstCard.current) {
      setCard(firstCard.current);
      setPhase("ready");
    }
  }, [actionPath]);

  // A different wallet (or none) in the middle of things: the prepared swap and any chain
  // belong to the old wallet, so start again from the first card.
  useEffect(() => {
    const before = previousAccount.current;
    previousAccount.current = account;
    if (before === null || before === account) return;
    const inProgress = busy.current || (firstCard.current !== null && card !== firstCard.current);
    reset(
      inProgress
        ? {
            tone: "warn",
            text: account
              ? "Your wallet changed, so we went back to the start. Nothing more was sent."
              : "Your wallet was disconnected, so we went back to the start. Nothing more was sent.",
            // A swap that had already been sent keeps its receipt link.
            signature: status?.signature,
          }
        : undefined
    );
    // `card` and `status` are read only to word the note; the trigger is the wallet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, reset]);

  /* ------------------------------------------------------------ the flow */

  /** Chain callback: tell the server which transaction was sent, show the card it answers with. */
  const followNext = useCallback(
    async (mine: number, href: string, wallet: string, signature: string, message?: string) => {
      setPhase("continuing");
      setStatus({ tone: "info", text: BUSY_TEXT.continuing!, message, signature });
      const res = await requestNextAction(href, wallet, signature);
      if (mine !== run.current) return;
      busy.current = false;
      setPhase("ready");
      if (!res.ok) {
        setStatus({ tone: "bad", text: res.message, message, signature, retry: { href, signature } });
        return;
      }
      setCard(res.data);
      setBaseUrl(href);
      setValues({});
      setFieldErrors({});
      setStatus({ tone: "info", text: "The swap you just approved was sent.", signature });
    },
    []
  );

  const press = useCallback(
    async (action: LinkedAction) => {
      if (busy.current) return;
      // No wallet yet: open the wallet picker and do nothing else.
      if (!account) {
        setVisible(true);
        return;
      }

      const problems: Record<string, string> = {};
      for (const param of action.parameters ?? []) {
        const problem = checkParameter(param, values[param.name] ?? "");
        if (problem) problems[param.name] = problem;
      }
      setFieldErrors(problems);
      if (Object.keys(problems).length > 0) return;

      const href = resolveActionUrl(
        fillHref(action.href, values),
        baseUrl,
        window.location.origin,
        sites.current
      );
      if (!href) {
        setStatus({
          tone: "bad",
          text: "This button points somewhere other than DustStock, so we did not open it. Nothing was sent.",
        });
        return;
      }

      busy.current = true;
      const mine = ++run.current;
      const wallet = account;
      setPhase("preparing");
      setStatus({ tone: "info", text: BUSY_TEXT.preparing! });

      const prepared = await requestTransaction(href, wallet);
      if (mine !== run.current) return;
      if (!prepared.ok) {
        busy.current = false;
        setPhase("ready");
        setStatus({ tone: "bad", text: prepared.message });
        return;
      }
      const { transaction, message, next } = prepared.data;

      // Show what is about to be signed before the wallet asks.
      setPhase("approving");
      setStatus({ tone: "info", text: BUSY_TEXT.approving!, message });
      await nextPaint();
      if (mine !== run.current) return;

      const result = await executeTransaction(transaction, connection, sendTransaction, (signature) => {
        if (mine !== run.current) return;
        setPhase("confirming");
        setStatus({ tone: "info", text: BUSY_TEXT.confirming!, message, signature });
      });
      if (mine !== run.current) return;

      if (result.status === "rejected") {
        // Nothing was signed, so there is nothing to report to the server: the sweep route's
        // callback is only for a swap that was handed to Solana. The same button asks again.
        busy.current = false;
        setPhase("ready");
        setStatus({
          tone: "warn",
          text: "Your wallet did not approve this, so nothing was sent. You can try again whenever you like.",
        });
        return;
      }
      if (result.status === "failed") {
        busy.current = false;
        setPhase("ready");
        setStatus({ tone: "bad", text: result.message, message, signature: result.signature });
        return;
      }

      // Sent: confirmed, or sent but not confirmed in time. Either way the transaction is
      // with Solana, so a chain moves on and the server checks the swap itself.
      const { signature } = result;
      if (next?.type === "post") {
        const nextHref = resolveActionUrl(next.href, href, window.location.origin, sites.current);
        if (!nextHref) {
          busy.current = false;
          setPhase("ready");
          setStatus({
            tone: "warn",
            text: "Your swap was sent, but the next step points somewhere other than DustStock, so we stopped here.",
            message,
            signature,
          });
          return;
        }
        await followNext(mine, nextHref, wallet, signature, message);
        return;
      }

      busy.current = false;
      setPhase("ready");
      if (next?.type === "inline") {
        setCard(next.action);
        setBaseUrl(href);
        setValues({});
        setFieldErrors({});
      }
      setStatus(
        result.status === "confirmed"
          ? { tone: "good", text: "Done. Solana confirmed it.", message, signature }
          : { tone: "warn", text: result.message, message, signature }
      );
    },
    [account, baseUrl, connection, followNext, sendTransaction, setVisible, values]
  );

  const retryNext = useCallback(async () => {
    const retry = status?.retry;
    if (busy.current || !retry || !account) return;
    busy.current = true;
    const mine = ++run.current;
    await followNext(mine, retry.href, account, retry.signature, status?.message);
  }, [account, followNext, status]);

  /* -------------------------------------------------------------- render */

  if (!card) {
    return (
      <section className={`ac-card panel-inset p-4 sm:p-5 ${className}`} aria-busy={!loadError}>
        {loadError ? (
          <div role="alert">
            <p className="text-sm leading-relaxed text-bone">{loadError}</p>
            <button type="button" onClick={() => void load()} className="btn-ghost btn-sm mt-4 min-h-11">
              Try again
            </button>
          </div>
        ) : (
          <div aria-label="Loading">
            <div className="flex items-center gap-3">
              <span className="skeleton h-11 w-11 shrink-0 rounded-xl" />
              <span className="skeleton h-5 w-3/5 rounded-md" />
            </div>
            <span className="skeleton mt-4 block h-3 w-full rounded-md" />
            <span className="skeleton mt-2 block h-3 w-4/5 rounded-md" />
            <span className="skeleton mt-5 block h-12 w-full rounded-full" />
          </div>
        )}
      </section>
    );
  }

  const simple = card.actions.filter((a) => !a.parameters?.length);
  const withInputs = card.actions.filter((a) => a.parameters?.length);
  const locked = working || card.disabled === true;
  const columns = simple.length >= 3 ? "ac-cols-3" : simple.length === 2 ? "ac-cols-2" : "";

  return (
    <section className={`ac-card panel-inset p-4 sm:p-5 ${className}`} aria-busy={working}>
      <WalletNotice className="mb-4 rounded-lg border" />
      <div key={`${card.type}:${card.title}`} className="ac-enter">
        <div className="flex items-start gap-3">
          {card.icon && isHttpUrl(card.icon) && !iconFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={card.icon}
              alt=""
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-xl border border-line bg-ink object-cover"
              onError={() => setIconFailed(true)}
            />
          ) : null}
          <h2 className="ac-title min-w-0 font-display text-xl leading-snug text-bone">{card.title}</h2>
        </div>

        {card.description && (
          <p className="ac-text mt-3 text-sm leading-relaxed text-mute">{card.description}</p>
        )}
        {card.error && (
          <p role="alert" className="ac-text mt-3 text-sm leading-relaxed text-warn">
            {card.error}
          </p>
        )}

        {simple.length > 0 && (
          <div className={`ac-actions mt-5 ${columns}`}>
            {simple.map((action) => (
              <button
                key={`${action.href}:${action.label}`}
                type="button"
                disabled={locked}
                onClick={() => void press(action)}
                className="btn-primary"
              >
                {action.label}
              </button>
            ))}
          </div>
        )}

        {withInputs.map((action, index) => (
          <form
            key={`${action.href}:${action.label}`}
            noValidate
            className="mt-4"
            onSubmit={(event) => {
              event.preventDefault();
              void press(action);
            }}
          >
            {(action.parameters ?? []).map((param) => (
              <ParameterField
                key={param.name}
                id={`${formId}-${index}-${param.name}`}
                param={param}
                value={values[param.name] ?? ""}
                error={fieldErrors[param.name]}
                disabled={locked}
                onChange={(value) => {
                  setValues((current) => ({ ...current, [param.name]: value }));
                  setFieldErrors((current) => {
                    if (!current[param.name]) return current;
                    const rest = { ...current };
                    delete rest[param.name];
                    return rest;
                  });
                }}
              />
            ))}
            <button
              type="submit"
              disabled={locked}
              className={`${simple.length > 0 ? "btn-ghost" : "btn-primary"} mt-3 w-full`}
            >
              {action.label}
            </button>
          </form>
        ))}

        {card.type === "completed" && (
          <button type="button" onClick={() => reset()} className="btn-ghost mt-5 w-full">
            Start again
          </button>
        )}
      </div>

      <div aria-live="polite" className="ac-status-slot">
        {status && (
          <div className="ac-status" data-tone={status.tone}>
            <p className="ac-status-line text-sm leading-relaxed">
              {working && <span aria-hidden="true" className="ac-pulse" />}
              <span>{status.text}</span>
            </p>
            {status.message && (
              <p className="ac-text mt-2 text-sm leading-relaxed text-bone">{status.message}</p>
            )}
            {(status.signature || status.retry) && (
              <p className="mt-1 flex flex-wrap items-center gap-x-5">
                {status.signature && (
                  <a
                    href={solscanTxUrl(status.signature)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ac-link"
                  >
                    See the receipt on Solscan
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
                {status.retry && (
                  <button
                    type="button"
                    disabled={working || !account}
                    onClick={() => void retryNext()}
                    className="ac-link"
                  >
                    Check again
                  </button>
                )}
              </p>
            )}
          </div>
        )}
      </div>

      {card.type === "action" && card.actions.length > 0 && (
        <p className="mt-4 text-xs leading-relaxed text-faint">
          {account
            ? "Nothing leaves your wallet until you approve it there."
            : connecting
              ? "Connecting your wallet."
              : "Press a button to connect your wallet. Nothing leaves it until you approve it there."}
        </p>
      )}

      <p className="mt-3">
        <CoinGeckoAttribution />
      </p>
    </section>
  );
}

function ParameterField({
  id,
  param,
  value,
  error,
  disabled,
  onChange,
}: {
  id: string;
  param: ActionParameter;
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const isNumber = param.type === "number";
  return (
    <div className="mt-3 first:mt-0">
      <label htmlFor={id} className="label-mono block">
        {param.label || param.name}
      </label>
      <input
        id={id}
        name={param.name}
        type={isNumber ? "number" : "text"}
        inputMode={isNumber ? "decimal" : undefined}
        step={isNumber ? "any" : undefined}
        min={isNumber ? param.min : undefined}
        max={isNumber ? param.max : undefined}
        required={param.required}
        disabled={disabled}
        value={value}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={`input mt-2 ${isNumber ? "num" : ""}`}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-xs leading-relaxed text-down">
          {error}
        </p>
      )}
    </div>
  );
}
