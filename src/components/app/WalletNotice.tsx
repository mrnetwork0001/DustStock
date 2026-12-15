"use client";

import { useWallet } from "@solana/wallet-adapter-react";

/**
 * Solflare's site scanner currently blocks approval requests from this address (seen
 * 15 Dec 2026 on the extension and the phone app), while the same trade goes through in
 * Phantom. We can't change that from here, so say it plainly before anyone hits the wall.
 */
export function WalletNotice({ className = "" }: { className?: string }) {
  const { wallet, connected } = useWallet();
  if (!connected || wallet?.adapter.name !== "Solflare") return null;
  return (
    <p
      role="note"
      className={`border-y border-line bg-ink px-4 py-2 text-center text-xs leading-relaxed text-mute ${className}`}
    >
      Solflare is currently blocking trades from newer sites, this one included. You can
      still look around and preview here. To trade, connect Phantom, which works today.
    </p>
  );
}
