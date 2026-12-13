import type { RawSplHolding } from "./solana";

/**
 * Demo wallet so judges without dust can try the whole flow in one click.
 *
 * Only the HOLDINGS are fixed here (real, well-known memecoin mints with made-up demo
 * balances). There are no prices in this file: /api/dust?demo=true prices these mints
 * live through exactly the same CoinGecko path as a real wallet.
 */

/** Deliberately not a valid Solana address, so it can never be mistaken for a real wallet. */
export const DEMO_WALLET_ADDRESS = "DEMO-WALLET";

export const DEMO_WALLET_HOLDINGS: RawSplHolding[] = [
  // BONK
  {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    balance: 4_200_000,
    rawAmount: "420000000000",
    decimals: 5,
    tokenProgram: "spl-token",
  },
  // dogwifhat (WIF)
  {
    mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    balance: 48,
    rawAmount: "48000000",
    decimals: 6,
    tokenProgram: "spl-token",
  },
  // Popcat
  {
    mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
    balance: 165,
    rawAmount: "165000000000",
    decimals: 9,
    tokenProgram: "spl-token",
  },
  // cat in a dogs world (MEW)
  {
    mint: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5",
    balance: 11_000,
    rawAmount: "1100000000",
    decimals: 5,
    tokenProgram: "spl-token",
  },
  // BOOK OF MEME (BOME)
  {
    mint: "ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82",
    balance: 3_400,
    rawAmount: "3400000000",
    decimals: 6,
    tokenProgram: "spl-token",
  },
];
