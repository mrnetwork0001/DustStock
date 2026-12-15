/**
 * Shareable page for the sweep, e.g. /sweep/NVDAx: "turn your leftover coins into NVIDIA".
 *
 * The page shows the card itself (ActionCard, our own client for the Action at
 * /api/actions/sweep/<symbol>), so the link works anywhere, with no outside viewer.
 * `public/actions.json` also maps `/sweep/*` to `/api/actions/sweep/*` for apps and wallets
 * that understand Solana Blinks.
 *
 * Server component. It makes no price request: the card can't know the wallet yet, and every
 * amount shown later comes from the Action's own responses.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { findTokenizedAsset } from "@/lib/tokens";
import type { TokenizedAsset } from "@/lib/types";
import { assetNameInSentence } from "@/components/asset-names";
import { TokenLogo } from "@/components/TokenLogo";
import { ActionCard } from "@/components/app/ActionCard";
import { WalletButton } from "@/components/app/WalletButton";
import { LogoMark, Wordmark } from "@/components/landing/LogoMark";
import { siteOrigins } from "@/lib/http";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ symbol: string }> };

/** Same rule as the sweep Action: stocks, funds and gold only, never digital dollars. */
function sweepTarget(symbol: string): TokenizedAsset | null {
  const asset = findTokenizedAsset(symbol);
  return asset && asset.category !== "Stablecoin" ? asset : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { symbol } = await params;
  const asset = sweepTarget(symbol);
  if (!asset) return { title: "Sweep not found" };
  const name = assetNameInSentence(asset.symbol, asset.name);
  const title = `Sweep your leftover coins into ${name} (${asset.symbol})`;
  const description = `Turn the small leftover coins in your Solana wallet into ${asset.name}, one coin at a time. You approve every swap in your own wallet.`;
  return {
    title,
    description,
    alternates: { canonical: `/sweep/${asset.symbol}` },
    openGraph: {
      title,
      description,
      url: `/sweep/${asset.symbol}`,
      images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "DustStock" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-image.png"],
    },
  };
}

export default async function SweepPage({ params }: PageProps) {
  const { symbol } = await params;
  const asset = sweepTarget(symbol);
  if (!asset) notFound();

  const name = assetNameInSentence(asset.symbol, asset.name);

  return (
    <main className="relative flex min-h-screen items-center justify-center px-4 py-12">
      <div className="fade-up w-full max-w-md">
        <div className="mb-8 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="logo-hover inline-flex items-center gap-2.5 rounded-xl"
            aria-label="Back to DustStock"
          >
            <LogoMark size={24} />
            <Wordmark />
          </Link>
          <WalletButton />
        </div>

        <div className="panel spotlight p-6 sm:p-7">
          <div className="flex items-center gap-4">
            <TokenLogo
              src={asset.iconUrl}
              symbol={asset.symbol}
              size={56}
              accentColor={asset.accentColor}
            />
            <div className="min-w-0">
              <h1 className="font-display text-3xl leading-tight text-bone">
                Sweep your leftover coins into {name}
              </h1>
              <p className="label-mono mt-1.5">
                {asset.symbol} / {asset.category}
              </p>
            </div>
          </div>

          <p className="mt-5 text-[15px] leading-relaxed text-mute">
            Small amounts of old coins tend to pile up in a wallet. This finds them and swaps
            them into {asset.name}, one coin at a time. You see each swap in your wallet and
            decide whether to approve it.
          </p>

          <div className="mt-6 grid gap-3">
            <ActionCard
              actionPath={`/api/actions/sweep/${encodeURIComponent(asset.symbol)}`}
              siteOrigins={siteOrigins()}
            />
            <Link href="/" className="btn-ghost">
              Open DustStock
            </Link>
          </div>

          <p className="mt-5 text-xs leading-relaxed text-mute">
            Want to pick the coins yourself, or see them all first? Open DustStock and use the
            sweeper there.
          </p>
        </div>
      </div>
    </main>
  );
}
