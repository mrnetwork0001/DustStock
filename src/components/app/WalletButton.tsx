"use client";

import dynamic from "next/dynamic";
import "./action-card.css";

/**
 * The wallet connect button for pages that don't use the main header (the shareable
 * /stock and /sweep pages). Loaded in the browser only, like the one in Header.tsx.
 */
const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  {
    ssr: false,
    loading: () => (
      <span aria-hidden="true" className="skeleton inline-block h-11 w-32 rounded-full" />
    ),
  }
);

export function WalletButton() {
  return (
    <div className="ac-wallet">
      <WalletMultiButton />
    </div>
  );
}
