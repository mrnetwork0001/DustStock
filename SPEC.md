# DustStock - Complete Product & Technical Specification

> **Hackathon:** Long Tail: A CoinGecko API Hackathon on Solana (Superteam × CoinGecko API)
> **Track:** Consumer Apps
> **Deadline:** December 15, 2026 (23:59 UTC)
> **Tagline:** Turn forgotten Solana memecoin dust into 24/7 tokenized stocks & gold - and share 1-click Stock Blinks anywhere.

---

## 1. Problem & Winning Thesis

1. **The Dust Graveyard:** Almost every active Solana user holds 5–30 forgotten long-tail SPL tokens worth $0.20–$15 each. Standard wallets can't price obscure long-tail tokens accurately, and swapping them one-by-one is tedious.
2. **Wall Street Sleeps, Solana Doesn't:** Traditional stock markets are closed evenings, weekends, and holidays. Tokenized stocks, ETFs, and commodities (e.g., SPYx, NVDAx, AAPLx, TSLAx, METAx, GLDx) trade 24/7 on Solana - yet most consumer crypto apps bury them under complex DEX interfaces.
3. **Why DustStock Wins Consumer Apps:**
   - **Zero-jargon consumer UX** (Robinhood / Apple Stocks feel - built for *"Could someone new to crypto use it without help?"*).
   - **Uses BOTH halves of CoinGecko's "Long Tail" theme:** 51M+ long-tail onchain Solana tokens *and* tokenized stocks/ETFs/commodities.
   - **Real Solana depth:** Wallet Adapter, live SPL token account scanning, Jupiter swap routing, and real **Solana Actions / Blinks** (`actions.json` + `/api/actions/stock/[symbol]`).
   - **Judge-friendly:** Includes a **1-click Demo Wallet mode** so judges without dust can experience the entire flow in 10 seconds, plus live Blink pages that DustStock shows itself (`/stock/NVDAx`, `/sweep/NVDAx`).

---

## 2. Core Features

### Feature A: Dust-to-Stocks Sweeper
- **Wallet Scan:** Connects Phantom / Solflare / Backpack (or Demo Wallet) and fetches all non-zero SPL token accounts via Solana RPC (`getParsedTokenAccountsByOwner`).
- **Long-Tail Pricing via CoinGecko Onchain API:** Batch-prices every mint address using CoinGecko's Solana onchain token price endpoint (`/onchain/simple/networks/solana/token_price/{addresses}`).
- **Smart Classification:**
  - **Sweepable Dust:** Tokens valued between `$0.05` and `$25.00` (configurable threshold) with valid price/liquidity.
  - **Zero-Liquidity / Dead Dust:** Unpriced or illiquid tokens flagged automatically so users don't waste gas.
  - **Core Holdings:** Larger positions (`> $25`) excluded by default from sweeping so users don't accidentally dump SOL/USDC/main bags.
- **1-Click Sweep:** User selects which dust tokens to sweep, picks a target tokenized asset (`SPYx`, `NVDAx`, `AAPLx`, `TSLAx`, `METAx`, `GLDx`, or `USDC`), previews estimated output via **Jupiter Quote API**, and signs the swap transaction(s).

### Feature B: 24/7 Tokenized Stocks & Gold Market
- Displays a curated list of Solana tokenized stocks, ETFs, and commodities with:
  - Live price & 24h % change from **CoinGecko API**
  - Live market status pill: **"Wall Street Closed · Trading Live 24/7 on Solana"** (calculated against NYSE/NASDAQ hours, America/New_York)
  - Plain-English asset descriptions (e.g. *"Tracks the S&P 500 Index"* - no DEX jargon)
  - **1-Click Buy** (SOL or USDC → tokenized stock via Jupiter)
  - **Copy Blink** button for every asset

### Feature C: Shareable Solana Blinks (Solana Actions)
- Implements the official **Solana Actions specification**:
  - `public/actions.json` mapping `/stock/*` → `/api/actions/stock/*`
  - `GET /api/actions/stock/[symbol]` returning Action metadata (title, live CoinGecko price in description, icon, and action buttons: `Buy $5`, `Buy $10`, `Buy $25`, `Custom $`)
  - `POST /api/actions/stock/[symbol]` accepting `{ account }` + `?amount=10`, building a Jupiter swap transaction (SOL → target tokenized stock), and returning `{ transaction, message }` with proper Solana Actions CORS headers (`Access-Control-Allow-Origin: *`, `X-Action-Version`, `X-Blockchain-Ids`).
- Verifiable live on DustStock's own pages, `https://duststock.mrnetwork.tech/stock/NVDAx` and `https://duststock.mrnetwork.tech/sweep/NVDAx` (and, when available, on `https://dial.to/?action=solana-action:<deployed-url>/api/actions/stock/NVDAx`).

---

## 3. Architecture & Data Flow

```text
Browser (Next.js App Router + Tailwind + Solana Wallet Adapter)
  ├── GET /api/stocks                ──► CoinGecko API (server-side proxy)
  ├── GET /api/dust?address=<pubkey> ──► Solana RPC (SPL accounts) + CoinGecko Onchain API (batch mint prices)
  ├── POST /api/swap                 ──► Jupiter Quote & Swap API (returns base64 serialized tx)
  └── GET/POST /api/actions/stock/[symbol] ──► Solana Actions / Blinks (CoinGecko price + Jupiter swap tx)
```

### Security & Compliance Rules (Hackathon Requirements)
- **Never expose `COINGECKO_API_KEY` to the browser.** All CoinGecko requests go through Next.js Route Handlers (`src/app/api/*`).
- **CoinGecko Attribution:** Visible *"Powered by CoinGecko API"* attribution with link to `https://www.coingecko.com/en/api` in the footer and next to market data.
- **`.env.example` only** in Git - never commit `.env.local` or real API keys.

---

## 4. CoinGecko API Endpoints Used

| Purpose | Endpoint | Notes |
| :--- | :--- | :--- |
| Batch-price long-tail Solana SPL dust | `GET /onchain/simple/networks/solana/token_price/{addresses}` | Supports comma-separated Solana mint addresses + `include_24hr_price_change=true` |
| Tokenized stock / commodity prices | `GET /simple/price` & `GET /onchain/simple/networks/solana/token_price/{addresses}` | Supports both Demo (`api.coingecko.com/api/v3`) and Pro/Analyst (`pro-api.coingecko.com/api/v3`) |
| Onchain token metadata & pool liquidity | `GET /onchain/networks/solana/tokens/{address}` | Used to enrich dust & tokenized stock liquidity/volume |

---

## 5. Submission Checklist (Superteam Earn - Consumer Apps)

- [ ] **Live deployed URL** (Vercel) with working Demo Mode + real Solana wallet connect
- [ ] **Public GitHub repository** with clean commit history
- [ ] **README.md** containing:
  - Setup steps & `.env.example`
  - *"How CoinGecko API is used"* section
  - *"How Solana is used"* section
  - 2–4 screenshots / GIFs
- [ ] **Demo Video (≤ 3 minutes)** on YouTube/Loom/X showing:
  1. Connecting wallet (or Demo Mode) → scanning long-tail dust priced by CoinGecko
  2. Sweeping dust into tokenized S&P 500 / NVDA
  3. Opening the 24/7 Tokenized Stock market while Wall Street is closed
  4. Opening a DustStock Blink page (`/stock/NVDAx`) and triggering a 1-click buy
- [ ] **Attribution:** CoinGecko API attributed wherever market data is displayed
