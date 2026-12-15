import { VersionedTransaction, type Connection } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import type { ApiError, SwapRequest, SwapResponse } from "@/lib/types";

/** Wrapped SOL mint - what "pay with SOL" means to /api/swap. */
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const LAMPORTS_PER_SOL = 1_000_000_000;

export type SwapApiResult =
  | { ok: true; data: SwapResponse }
  | { ok: false; code?: ApiError["code"]; message: string };

/** POST /api/swap. Never throws - failures come back as `{ ok: false }` with a plain-English message. */
export async function requestSwap(
  body: SwapRequest,
  signal?: AbortSignal
): Promise<SwapApiResult> {
  try {
    const res = await fetch("/api/swap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const err = (data || {}) as Partial<ApiError>;
      return {
        ok: false,
        code: err.code,
        message:
          err.code === "NO_ROUTE"
            ? "Can't be traded right now."
            : err.code === "PRICE_IMPACT"
              ? "Too little available to trade this at a fair price."
              : err.error || "We couldn't prepare this trade. Please try again.",
      };
    }
    const ok = data as SwapResponse | null;
    if (!ok || !ok.quote || typeof ok.quote.outAmount !== "string") {
      return {
        ok: false,
        message: "We couldn't prepare this trade. Please try again.",
      };
    }
    return { ok: true, data: ok };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, message: "Cancelled." };
    }
    return {
      ok: false,
      message: "Couldn't reach DustStock. Check your connection and try again.",
    };
  }
}

export function solscanTxUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}`;
}

function errorText(err: unknown): string {
  if (err instanceof Error) return `${err.name} ${err.message}`;
  return String(err);
}

interface WalletishError {
  name?: string;
  message?: string;
  code?: number;
  /** wallet-adapter wraps the wallet's own error here */
  error?: { code?: number; message?: string };
}

/**
 * True only when the wallet itself reports that the user said no: the standard
 * "user rejected" code 4001, or a wallet-adapter sign/send error whose message says so.
 * Other errors that merely contain words like "denied" (e.g. an RPC "access denied") are not rejections.
 */
export function isUserRejection(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as WalletishError;
  if (e.code === 4001 || e.error?.code === 4001) return true;
  const fromWallet =
    e.name === "WalletSignTransactionError" ||
    e.name === "WalletSendTransactionError";
  if (!fromWallet) return false;
  const text = `${e.message ?? ""} ${e.error?.message ?? ""}`;
  return /user rejected|rejected the request|user denied|user cancel|request (was )?cancel|transaction cancel|user declined/i.test(
    text
  );
}

function friendlySendError(err: unknown): string {
  const inner =
    err && typeof err === "object"
      ? (err as WalletishError).error?.message ?? ""
      : "";
  const text = `${errorText(err)} ${inner}`;
  if (
    /\b(403|429)\b|forbidden|too many requests|failed to fetch|networkerror|network request failed|load failed/i.test(
      text
    )
  ) {
    return "The Solana network connection is busy or blocked. Nothing was sent - please try again in a moment.";
  }
  if (/insufficient|not enough|0x1\b/i.test(text)) {
    return "There isn't enough balance in your wallet for this trade and its small network fee.";
  }
  if (/blockhash|expired/i.test(text)) {
    return "This request took too long and expired. Nothing was sent - please try again.";
  }
  return "Your wallet couldn't send this trade. Nothing was sent.";
}

export type ExecuteResult =
  | { status: "confirmed"; signature: string }
  /** The user said no in their wallet. Nothing was sent. */
  | { status: "rejected" }
  | { status: "failed"; signature?: string; message: string }
  /** Sent, but we couldn't confirm the outcome in time. The receipt link is the source of truth. */
  | { status: "unconfirmed"; signature: string; message: string };

const CONFIRM_POLL_MS = 2_000;
const CONFIRM_TIMEOUT_MS = 75_000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Wait for a sent transaction by polling its status ourselves, with a hard time limit.
 * (connection.confirmTransaction relies on a websocket and can wait forever on some RPCs.)
 */
async function waitForConfirmation(
  connection: Connection,
  signature: string
): Promise<"confirmed" | "failed" | "timeout"> {
  const deadline = Date.now() + CONFIRM_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const res = await connection.getSignatureStatuses([signature]);
      const status = res.value[0];
      if (status) {
        if (status.err) return "failed";
        if (
          status.confirmationStatus === "confirmed" ||
          status.confirmationStatus === "finalized"
        ) {
          return "confirmed";
        }
      }
    } catch {
      // A failed status check says nothing about the trade itself - keep polling.
    }
    await sleep(CONFIRM_POLL_MS);
  }
  return "timeout";
}

/**
 * Sign + send a base64 transaction, then wait (at most ~75s) for it to confirm.
 * Never throws. `onSent` fires as soon as the wallet has approved and sent it.
 * Shared by the in-app trades (executeSwap) and the Blink card (ActionCard).
 */
export async function executeTransaction(
  transactionBase64: string,
  connection: Connection,
  sendTransaction: WalletContextState["sendTransaction"],
  onSent?: (signature: string) => void
): Promise<ExecuteResult> {
  let signature: string;
  try {
    const bytes = Uint8Array.from(atob(transactionBase64), (c) =>
      c.charCodeAt(0)
    );
    const tx = VersionedTransaction.deserialize(bytes);
    signature = await sendTransaction(tx, connection);
  } catch (err) {
    if (isUserRejection(err)) return { status: "rejected" };
    return { status: "failed", message: friendlySendError(err) };
  }

  onSent?.(signature);

  const outcome = await waitForConfirmation(connection, signature);
  if (outcome === "confirmed") return { status: "confirmed", signature };
  if (outcome === "failed") {
    return {
      status: "failed",
      signature,
      message:
        "The trade didn't go through, so your tokens stayed in your wallet.",
    };
  }
  return {
    status: "unconfirmed",
    signature,
    message:
      "This was sent, but we couldn't confirm it in time. Open the receipt to see whether it went through.",
  };
}

/**
 * Sign + send a transaction built by /api/swap, then wait (at most ~75s) for it to confirm.
 * Never throws. `onSent` fires as soon as the wallet has approved and sent it.
 */
export async function executeSwap(
  swap: SwapResponse,
  connection: Connection,
  sendTransaction: WalletContextState["sendTransaction"],
  onSent?: (signature: string) => void
): Promise<ExecuteResult> {
  if (!swap.swapTransaction) {
    return {
      status: "failed",
      message: "We couldn't prepare this trade. Please try again.",
    };
  }
  return executeTransaction(swap.swapTransaction, connection, sendTransaction, onSent);
}

/* ------------------------------------------------- one approval for several trades */

export type SignAllTransactions = NonNullable<WalletContextState["signAllTransactions"]>;

export type SignBatchResult =
  | { status: "signed"; transactions: VersionedTransaction[] }
  /** The user said no in their wallet. Nothing was signed, so nothing can be sent. */
  | { status: "rejected" }
  | { status: "failed"; message: string };

/**
 * Ask the wallet to approve several prepared trades in one request. Nothing is sent here:
 * the wallet hands back signed trades and `sendSignedBatch` sends them. Never throws.
 */
export async function signBatch(
  transactionsBase64: string[],
  signAllTransactions: SignAllTransactions
): Promise<SignBatchResult> {
  try {
    const txs = transactionsBase64.map((b64) =>
      VersionedTransaction.deserialize(
        Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      )
    );
    const signed = await signAllTransactions(txs);
    if (signed.length !== txs.length) {
      return {
        status: "failed",
        message: "Your wallet didn't approve every trade. Nothing was sent.",
      };
    }
    return { status: "signed", transactions: signed };
  } catch (err) {
    if (isUserRejection(err)) return { status: "rejected" };
    return {
      status: "failed",
      message: "Your wallet couldn't approve these trades together. Nothing was sent.",
    };
  }
}

const BATCH_CONFIRM_TIMEOUT_MS = 30_000;

/**
 * Send trades the wallet has already approved, strictly one after another: each one is sent
 * only when the one before it has finished. Wallets attach a safety check to every trade that
 * expects the wallet to look the way it did at approval, so trades must land in the order they
 * were approved in. `onSent` and `onResult` get each trade's position in the list. Never throws.
 */
export async function sendSignedBatch(
  transactions: VersionedTransaction[],
  connection: Connection,
  onSent: (index: number, signature: string) => void,
  onResult: (index: number, result: ExecuteResult) => void
): Promise<void> {
  for (let i = 0; i < transactions.length; i++) {
    let signature: string;
    try {
      signature = await connection.sendRawTransaction(transactions[i].serialize(), {
        maxRetries: 3,
      });
    } catch (err) {
      onResult(i, {
        status: "failed",
        message: /blockhash|expired/i.test(errorText(err))
          ? "This trade waited too long and expired. Nothing was sent for this coin."
          : /\b(403|429)\b|failed to fetch|networkerror|load failed/i.test(errorText(err))
            ? "The Solana network connection is busy. Nothing was sent for this coin."
            : "This trade no longer matched the preview, so it wasn't sent. The coin stayed in your wallet.",
      });
      continue;
    }
    onSent(i, signature);

    let outcome: "confirmed" | "failed" | "timeout" = "timeout";
    const deadline = Date.now() + BATCH_CONFIRM_TIMEOUT_MS;
    while (Date.now() < deadline) {
      try {
        const status = (await connection.getSignatureStatuses([signature])).value[0];
        if (status?.err) {
          outcome = "failed";
          break;
        }
        if (
          status?.confirmationStatus === "confirmed" ||
          status?.confirmationStatus === "finalized"
        ) {
          outcome = "confirmed";
          break;
        }
      } catch {
        // A failed status check says nothing about the trade itself - keep polling.
      }
      await sleep(1_000);
    }
    onResult(
      i,
      outcome === "confirmed"
        ? { status: "confirmed", signature }
        : outcome === "failed"
          ? {
              status: "failed",
              signature,
              message: "The trade didn't go through, so your tokens stayed in your wallet.",
            }
          : {
              status: "unconfirmed",
              signature,
              message:
                "This was sent, but we couldn't confirm it in time. Open the receipt to see whether it went through.",
            }
    );
  }
}
