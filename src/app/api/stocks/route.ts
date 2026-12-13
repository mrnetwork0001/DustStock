import { NextResponse } from "next/server";
import { fetchSolPrice, fetchTokenizedStocksMarket } from "@/lib/coingecko";
import { devDetail } from "@/lib/http";
import { getWallStreetStatus } from "@/lib/solana";
import type { ApiError, StocksResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // fetchSolPrice shares one cached CoinGecko call with the market fetch (no extra request).
    const [market, sol] = await Promise.all([fetchTokenizedStocksMarket(), fetchSolPrice()]);

    const body: StocksResponse = {
      assets: market.assets,
      marketStatus: getWallStreetStatus(),
      solPriceUsd: sol?.priceUsd ?? null,
      solPriceFetchedAt: sol ? new Date(sol.fetchedAt).toISOString() : null,
      pricingAvailable: market.pricingAvailable,
      ...(market.pricingMessage ? { pricingMessage: market.pricingMessage } : {}),
      attribution: { provider: "CoinGecko API", url: "https://www.coingecko.com/en/api" },
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const body: ApiError = {
      error: "We couldn't load the market right now. Please try again in a moment.",
      code: "UPSTREAM",
      ...devDetail(error),
    };
    return NextResponse.json(body, { status: 502 });
  }
}
