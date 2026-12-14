/**
 * Checks on Solana that a swap really happened, instead of trusting whoever reports it.
 *
 * Used by the Sweep Blink callback: a coin is only ever described as "swapped" when the
 * transaction itself shows this wallet signed it, it succeeded, the wallet's balance of the
 * coin went down and its balance of the stock went up.
 */
import type { Connection } from "@solana/web3.js";

export interface SwapCheck {
  /** Transaction signature reported by the Blink client (untrusted) */
  signature: unknown;
  /** Wallet that should have signed the swap */
  account: string;
  /** Mint of the coin that should have been sold */
  soldMint: string;
  /** Mint of the asset that should have been bought */
  boughtMint: string;
}

const SIGNATURE_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const ATTEMPTS = 3;
const RETRY_DELAY_MS = 1500;

interface Balance {
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string };
}

/** Total raw balance of `mint` held by `owner` in one side (pre or post) of a transaction. */
function ownedAmount(balances: readonly Balance[] | null | undefined, owner: string, mint: string): bigint {
  let total = BigInt(0);
  for (const b of balances ?? []) {
    if (b.owner !== owner || b.mint !== mint) continue;
    try {
      total += BigInt(b.uiTokenAmount.amount);
    } catch {
      // unreadable amount: counts as nothing
    }
  }
  return total;
}

/**
 * true  = verified on-chain: succeeded, signed by `account`, sold coin down, bought asset up.
 * false = anything else (not found yet, failed, another wallet's transaction, a different
 *         trade, RPC trouble). The caller must then say "could not confirm", nothing more.
 */
export async function verifySwap(connection: Connection, check: SwapCheck): Promise<boolean> {
  const { signature, account, soldMint, boughtMint } = check;
  if (typeof signature !== "string" || !SIGNATURE_PATTERN.test(signature)) return false;

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    let tx;
    try {
      tx = await connection.getTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
    } catch {
      return false;
    }
    if (tx) {
      const meta = tx.meta;
      if (!meta || meta.err !== null) return false;

      // Signers are the first `numRequiredSignatures` static account keys.
      const message = tx.transaction.message;
      const signers = message.staticAccountKeys
        .slice(0, message.header.numRequiredSignatures)
        .map((key) => key.toBase58());
      if (!signers.includes(account)) return false;

      const soldBefore = ownedAmount(meta.preTokenBalances, account, soldMint);
      const soldAfter = ownedAmount(meta.postTokenBalances, account, soldMint);
      const boughtBefore = ownedAmount(meta.preTokenBalances, account, boughtMint);
      const boughtAfter = ownedAmount(meta.postTokenBalances, account, boughtMint);
      return soldAfter < soldBefore && boughtAfter > boughtBefore;
    }
    // Not visible yet: the RPC node may be a moment behind the wallet's.
    if (attempt < ATTEMPTS - 1) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
  return false;
}
