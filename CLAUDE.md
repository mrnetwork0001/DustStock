# CLAUDE.md - Handoff Guide for Claude Code

This repository is **DustStock**, a Consumer Apps entry for **Long Tail: A CoinGecko API Hackathon on Solana** (deadline: **Dec 15, 2026, 23:59 UTC**).

Read `SPEC.md` first for the full product and judging strategy.

## Quick Start

```bash
npm install
cp .env.example .env.local
# Add your COINGECKO_API_KEY (Demo or Analyst/Pro) and SOLANA_RPC_URL (server-only; the browser uses /api/rpc)
npm run dev
```

## Official CoinGecko Claude Code Setup (Run Once)

```bash
npx skills add coingecko/skills -g -y
claude mcp add --transport http coingecko https://mcp.pro-api.coingecko.com/mcp
claude mcp add --transport http coingecko-docs https://docs.coingecko.com/mcp
```

## Official Consumer Apps Track Rules & Links

- **Track Lens:** *"Could someone new to crypto use it without help?"* Keep the interface simple - hard data work lives in the code, users get a clear answer without jargon or ten-tab dashboards.
- **Judging Criteria:** Usefulness · CoinGecko data at work · Execution (runnable from README) · Solana integration (onchain data, wallets, payments, programs, Actions/Blinks) · Design & 3-min demo.
- **Disqualifications:** No slides/mockups without working build, no thin skin over Builder Kit recipes, no leaked API keys, no fabricated results, one project = one track.
- **Attribution:** Follow the [CoinGecko Attribution Guide](https://brand.coingecko.com/resources/attribution-guide) wherever CoinGecko data is shown.
- **Useful Docs:** [Endpoint Overview](https://docs.coingecko.com/reference/endpoint-overview) · [Querying Onchain Data (`solana`)](https://docs.coingecko.com/docs/querying-onchain-data) · [Long Tail Builder Kit](https://faint-thicket-5vqq.here.now/) · [Consumer Wallet Recipe](https://faint-thicket-5vqq.here.now/recipes/consumer-wallet/)
- **Bonus Idea from Official Prompt:** Show each tokenized stock's **price against its reference asset** and **pool liquidity before you trade** (using CoinGecko RWA endpoints, onchain token prices, and pool liquidity) - easy high-impact upgrade for Claude Code to add to `StockMarket.tsx`!

## Architecture Map

- `src/lib/tokens.ts` - Curated Solana tokenized stocks, ETFs, and commodities registry (mint addresses, symbols, names, categories, CoinGecko IDs). **Verify/update any mainnet xStocks / tokenized stock mint addresses before final deploy.**
- `src/lib/coingecko.ts` - Server-side CoinGecko API client supporting both `demo` (`x-cg-demo-api-key`) and `pro` (`x-cg-pro-api-key`) tiers, with in-memory TTL caching. No fallback prices: a value is live CoinGecko data or `null`.
- `src/lib/solana.ts` - Solana RPC SPL token account scanner, dust classifier (`sweepable` / `dead` / `core`), and NYSE/NASDAQ market-hours detector.
- `src/lib/jupiter.ts` - Jupiter Quote & Swap transaction builder (`lite-api.jup.ag/swap/v1` by default; the old `quote-api.jup.ag/v6` is dead).
- `src/lib/demo-wallet.ts` - Realistic demo wallet dataset for judges without dust.
- `src/app/api/stocks/route.ts` - Live 24/7 tokenized stocks & gold prices from CoinGecko.
- `src/app/api/dust/route.ts` - Scans a Solana wallet (or `?demo=true`), batch-prices SPL tokens via CoinGecko Onchain API.
- `src/app/api/swap/route.ts` - Builds a Jupiter swap transaction for the Dust Sweeper or 1-Click Stock Buy.
- `src/app/api/actions/stock/[symbol]/route.ts` - Official Solana Actions / Blinks `GET` & `POST` endpoint with full CORS headers.
- `public/actions.json` - Solana Actions discovery manifest.
- `src/components/` - `WalletProvider.tsx`, `Header.tsx`, `DustSweeper.tsx`, `StockMarket.tsx`, `Footer.tsx`.

## High-Priority Tasks to Complete Before Submission

1. **Verify Live Mainnet Tokenized Stock Mints (`src/lib/tokens.ts`):**
   - Confirm the exact live Solana SPL mint addresses for tokenized stocks/ETFs/gold (e.g., Backed Finance xStocks `SPYx`, `NVDAx`, `AAPLx`, `TSLAx`, `METAx`, `GLDx`; verified 2026-12-13, all Token-2022 with 8 decimals) against CoinGecko's Solana onchain endpoints and Jupiter's verified token list so swaps execute cleanly on mainnet.
2. **Wire Live CoinGecko Analyst API Key:**
   - Set `COINGECKO_API_KEY` and `COINGECKO_API_TIER=pro` (or `demo`) in `.env.local` and Vercel env vars.
   - Optionally enrich `/api/stocks` with 7-day sparklines or 24h volume from CoinGecko's onchain pool endpoints.
3. **End-to-End Test Jupiter Swaps & Dust Sweep:**
   - Test a real small swap on Solana mainnet (e.g. $1 dust → tokenized stock or USDC) and ensure clear toast/status feedback with Solscan tx link.
   - Handle sequential signing cleanly when sweeping multiple dust tokens (with a progress stepper: `Signing 1 of 3...`).
4. **Verify Solana Blinks on the app's own pages:**
   - Deploy to Vercel.
   - Test `https://<your-vercel-domain>/stock/NVDAx` and `https://<your-vercel-domain>/sweep/NVDAx` (the app shows its own Blink cards with `src/components/app/ActionCard.tsx`).
   - Optional second viewer, when available: `https://dial.to/?action=solana-action:https://<your-vercel-domain>/api/actions/stock/NVDAx`. Keep `public/actions.json` and the CORS headers valid for it.
5. **Polish & Submission Assets:**
   - Take 3–4 crisp screenshots/GIFs and add them to `README.md`.
   - Record a ≤ 3-minute demo video (YouTube/Loom/X).
   - Double-check no real API keys are committed anywhere.

## Coding Rules
- Never expose `COINGECKO_API_KEY` in client components (`"use client"`).
- Keep the UI consumer-friendly (plain English, no intimidating DeFi jargon).
- Always display CoinGecko API attribution wherever market data is shown.
