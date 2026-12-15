"use client";

import { useWallet } from "@solana/wallet-adapter-react";

/**
 * Solflare's site scanner currently blocks approval requests from the vercel.app address (seen
 * 15 Dec 2026 on the extension and the phone app; duststock.mrnetwork.tech is not blocked), while the same trade goes through in
 * Phantom. We can't change that from here, so say it plainly before anyone hits the wall.
 */
export function WalletNotice({ className = "" }: { className?: string }) {
  const { wallet, connected } = useWallet();
  // Seen only on the shared vercel.app address; on the site's own domain Solflare lets trades through.
  const onSharedHost =
    typeof window !== "undefined" && window.location.hostname.endsWith(".vercel.app");
  if (!connected || !onSharedHost || wallet?.adapter.name !== "Solflare") return null;
  return (
    <p
      role="note"
      className={`border-y border-line bg-ink px-4 py-2 text-center text-xs leading-relaxed text-mute ${className}`}
    >
      Solflare is currently blocking trades from newer sites, this one included. You can
      still look around and preview here. To trade with Solflare, open duststock.mrnetwork.tech instead.
    </p>
  );
}
