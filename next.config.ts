import type { NextConfig } from "next";

/**
 * CORS for Solana Actions / Blinks. Blink clients (dial.to, wallets, X unfurlers) fetch
 * `/actions.json` and the Action API cross-origin, so these two paths, and only these,
 * allow any origin. The route handler sets the same headers itself; this also covers
 * framework-generated responses (404/405) under /api/actions.
 */
const ACTIONS_CORS_HEADERS = [
  { key: "Access-Control-Allow-Origin", value: "*" },
  { key: "Access-Control-Allow-Methods", value: "GET,POST,PUT,OPTIONS" },
  {
    key: "Access-Control-Allow-Headers",
    value:
      "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  },
  { key: "Access-Control-Expose-Headers", value: "X-Action-Version, X-Blockchain-Ids" },
];

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "assets.coingecko.com" },
      { protocol: "https", hostname: "coin-images.coingecko.com" },
      { protocol: "https", hostname: "xstocks-metadata.backed.fi" },
      { protocol: "https", hostname: "static.datapi.jup.ag" },
    ],
  },
  async headers() {
    return [
      {
        source: "/actions.json",
        headers: [...ACTIONS_CORS_HEADERS, { key: "Content-Type", value: "application/json" }],
      },
      {
        source: "/api/actions/:path*",
        headers: ACTIONS_CORS_HEADERS,
      },
    ];
  },
};

export default nextConfig;
