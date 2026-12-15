/**
 * Shareable page for one tokenized asset, e.g. /stock/NVDAx.
 *
 * The page shows the buy card itself (ActionCard, our own client for the Action at
 * /api/actions/stock/<symbol>), so the link works anywhere, with no outside viewer.
 * `public/actions.json` also maps `/stock/*` to `/api/actions/stock/*`, so apps and wallets
 * that understand Solana Blinks can show the same card in place.
 * Server component: the CoinGecko key never leaves the server.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { fetchTokenizedStocksMarket } from "@/lib/coingecko";
import { getWallStreetStatus } from "@/lib/solana";
import { findTokenizedAsset } from "@/lib/tokens";
import { CoinGeckoAttribution } from "@/components/Attribution";
import { TokenLogo } from "@/components/TokenLogo";
import { ActionCard } from "@/components/app/ActionCard";
import { WalletButton } from "@/components/app/WalletButton";
import { LogoMark, Wordmark } from "@/components/landing/LogoMark";
import { siteOrigins } from "@/lib/http";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ symbol: string }> };

async function getOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured && !/localhost|127\.0\.0\.1/.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (host) {
    const proto =
      h.get("x-forwarded-proto") ?? (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https");
    return `${proto}://${host}`;
  }
  return (configured || "http://localhost:3000").replace(/\/+$/, "");
}

function formatUsd(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { symbol } = await params;
  const asset = findTokenizedAsset(symbol);
  if (!asset) return { title: "Asset not found" };
  const title = `Buy ${asset.name} (${asset.symbol}) on Solana`;
  return {
    title,
    description: asset.description,
    alternates: { canonical: `/stock/${asset.symbol}` },
    openGraph: {
      title,
      description: asset.description,
      url: `/stock/${asset.symbol}`,
      images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "DustStock" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: asset.description,
      images: ["/og-image.png"],
    },
  };
}

export default async function StockPage({ params }: PageProps) {
  const { symbol } = await params;
  const asset = findTokenizedAsset(symbol);
  if (!asset) notFound();

  let priceUsd: number | null = null;
  let change24h: number | null = null;
  try {
    const market = await fetchTokenizedStocksMarket();
    const live = market.assets.find((item) => item.symbol === asset.symbol);
    if (live && typeof live.priceUsd === "number" && Number.isFinite(live.priceUsd)) {
      priceUsd = live.priceUsd;
      change24h =
        typeof live.change24h === "number" && Number.isFinite(live.change24h) ? live.change24h : null;
    }
  } catch {
    // No live price: the page shows none rather than a made-up one.
  }

  const wallStreet = getWallStreetStatus();
  const origin = await getOrigin();
  const shareUrl = `${origin}/stock/${encodeURIComponent(asset.symbol)}`;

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
              <h1 className="truncate font-display text-3xl leading-tight text-bone">
                {asset.name}
              </h1>
              <p className="label-mono mt-1.5">
                {asset.symbol} / {asset.category}
              </p>
            </div>
          </div>

          <p className="mt-5 text-[15px] leading-relaxed text-mute">{asset.description}</p>

          <div className="panel-inset mt-6 p-5">
            {priceUsd !== null ? (
              <>
                <div className="label-mono">Live price on Solana</div>
                <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="num text-4xl leading-none text-bone">
                    {formatUsd(priceUsd)}
                  </span>
                  {change24h !== null && (
                    <span className={`num text-sm ${change24h >= 0 ? "text-up" : "text-down"}`}>
                      {change24h >= 0 ? "+" : ""}
                      {change24h.toFixed(2)}% today
                    </span>
                  )}
                </div>
                <p className="mt-3">
                  <CoinGeckoAttribution />
                </p>
              </>
            ) : (
              <p className="text-sm leading-relaxed text-mute">
                The live price isn&apos;t available right now. We never show an estimated price, so
                please check back in a minute.
              </p>
            )}
          </div>

          <p className="label-mono mt-5 flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`status-dot h-1.5 w-1.5 shrink-0 rounded-full ${
                wallStreet.wallStreetOpen ? "bg-lime" : "bg-warn"
              }`}
            />
            {wallStreet.wallStreetOpen
              ? "Trading 24/7 on Solana"
              : "Wall Street is closed. Still trading on Solana"}
          </p>

          <div className="mt-6 grid gap-3">
            <ActionCard
              actionPath={`/api/actions/stock/${encodeURIComponent(asset.symbol)}`}
              siteOrigins={siteOrigins()}
            />
            <Link href="/" className="btn-ghost">
              Open DustStock
            </Link>
          </div>

          <span className="hairline mt-7" />
          <div className="pt-5">
            <p className="label-mono">Share this link</p>
            <p className="num mt-2 break-all rounded-xl border border-line bg-ink px-3 py-2.5 text-xs text-bone">
              {shareUrl}
            </p>
            <p className="mt-3 text-xs leading-relaxed text-mute">
              Anyone who opens it lands on this page and can buy {asset.symbol} with their own
              wallet. Apps that support Solana Blinks can show the same buttons right in the post.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
