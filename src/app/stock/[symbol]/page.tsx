/**
 * Shareable page for one tokenized asset, e.g. /stock/NVDAx.
 *
 * `public/actions.json` maps `/stock/*` to `/api/actions/stock/*`, so pasting this page's
 * link into a Blink-aware app (X with a Blinks wallet, dial.to) shows the buy card.
 * Server component: the CoinGecko key never leaves the server.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { fetchTokenizedStocksMarket } from "@/lib/coingecko";
import { getWallStreetStatus } from "@/lib/solana";
import { findTokenizedAsset } from "@/lib/tokens";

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
  const actionUrl = `${origin}/api/actions/stock/${encodeURIComponent(asset.symbol)}`;
  const dialUrl = `https://dial.to/?action=${encodeURIComponent(`solana-action:${actionUrl}`)}`;
  const shareUrl = `${origin}/stock/${encodeURIComponent(asset.symbol)}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 py-12 text-zinc-50">
      <div className="w-full max-w-md">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-zinc-400 hover:text-zinc-100"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={24} height={24} className="h-6 w-6 rounded-md" />
          <span aria-hidden="true">&larr;</span> Back to DustStock
        </Link>

        <div className="rounded-3xl border border-zinc-800 bg-zinc-900 p-6 shadow-xl">
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={asset.iconUrl}
              alt=""
              width={56}
              height={56}
              className="h-14 w-14 rounded-2xl bg-zinc-800 object-cover"
            />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold tracking-tight">{asset.name}</h1>
              <p className="text-sm text-zinc-400">
                {asset.symbol} &middot; {asset.category}
              </p>
            </div>
          </div>

          <p className="mt-5 text-sm leading-relaxed text-zinc-300">{asset.description}</p>

          <div className="mt-5 rounded-2xl bg-zinc-950 p-4">
            {priceUsd !== null ? (
              <>
                <div className="flex items-baseline gap-3">
                  <span className="text-3xl font-bold tabular-nums">{formatUsd(priceUsd)}</span>
                  {change24h !== null && (
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        change24h >= 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {change24h >= 0 ? "+" : ""}
                      {change24h.toFixed(2)}% today
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs text-zinc-500">
                  Live price on Solana. Powered by{" "}
                  <a
                    href="https://www.coingecko.com/en/api"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-zinc-300 underline underline-offset-2 hover:text-emerald-400"
                  >
                    CoinGecko API
                  </a>
                </p>
              </>
            ) : (
              <p className="text-sm text-zinc-400">
                The live price isn&apos;t available right now. We never show an estimated price, so
                please check back in a minute.
              </p>
            )}
          </div>

          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {wallStreet.wallStreetOpen
              ? "Trading 24/7 on Solana"
              : "Wall Street is closed. Still trading on Solana"}
          </p>

          <div className="mt-6 grid gap-3">
            <a
              href={dialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-emerald-500 px-5 py-3 text-center text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Buy {asset.symbol} with one click
            </a>
            <Link
              href="/"
              className="rounded-full border border-zinc-700 px-5 py-3 text-center text-sm font-semibold text-zinc-100 hover:bg-zinc-800"
            >
              Open DustStock
            </Link>
          </div>

          <div className="mt-6 border-t border-zinc-800 pt-4">
            <p className="text-xs font-medium text-zinc-400">Share this link</p>
            <p className="mt-1 break-all rounded-lg bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-300">
              {shareUrl}
            </p>
            <p className="mt-2 text-xs text-zinc-500">
              Anyone who opens it in a wallet or app that supports Solana Blinks can buy{" "}
              {asset.symbol} right from the post.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
