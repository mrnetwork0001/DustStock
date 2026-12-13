<p align="center">
  <img src="public/icon-512.png" alt="DustStock" width="96" height="96" />
</p>

# DustStock

**Turn the forgotten leftover tokens in your Solana wallet into tokenized stocks and gold, in a few clicks.**
Tokenized stocks trade on Solana 24/7, even when Wall Street is closed, and every one of them can be shared as a one-click "Buy" link (a Solana Blink).

Built for **Long Tail: A CoinGecko API Hackathon on Solana** (Superteam × CoinGecko API), **Consumer Apps** track.

| | |
| :--- | :--- |
| Live app | **TODO: add deployed URL** |
| Demo video (3 min or less) | **TODO: add video link** |
| Example Blink | **TODO: add `https://dial.to/?action=solana-action:https://<deployed-domain>/api/actions/stock/NVDAx`** |

---

## Try it in 30 seconds (no wallet needed)

1. Open the app (live URL above, or `http://localhost:3000` after the [setup](#setup-from-clone-to-running) below).
2. Switch on **Demo Wallet**. It loads a sample wallet of real Solana tokens, priced live by CoinGecko.
3. Pick the leftovers you want to sweep, choose what to turn them into (for example the S&P 500 or gold), and look at the preview of what you would receive.
4. Scroll to the market section to see live prices for each tokenized stock, and copy a share link (Blink) for any of them.

Demo Wallet previews swaps with real quotes but **never sends a transaction**. To do it for real, connect your own wallet.

---

## Features

- **Dust sweeper.** Scans a Solana wallet for small leftover tokens, prices every one of them, and sorts them into three plain-English groups: worth sweeping, not worth it (no active market), and bigger holdings that are left alone by default.
- **Sweep into stocks or gold.** Convert the selected leftovers into a tokenized stock, ETF or gold token (SPYx, NVDAx, AAPLx, TSLAx, METAx, GLDx) or into USDC. You see an estimate before you sign anything.
- **24/7 tokenized stock market.** A short, curated list with live prices, a one-line description of what each asset tracks, and a status pill that tells you whether Wall Street is open right now.
- **One-click share links (Solana Blinks).** Every asset has a link that turns into a "Buy $5 / $10 / $25 / other amount" card in any app that supports Solana Actions. Each asset also has a simple shareable page at `/stock/<symbol>`.
- **Demo Wallet.** The whole flow works for judges and newcomers without connecting a wallet or holding any tokens.

---

## How CoinGecko API is used

Every CoinGecko request is made on the server, from `src/lib/coingecko.ts`, and reaches the browser only through this app's own API routes. The API key is never sent to the browser.

| What the app needs | CoinGecko endpoint | Where it is used |
| :--- | :--- | :--- |
| Price, 24h change and pool liquidity for every token found in a wallet, in batches | `GET /onchain/simple/networks/solana/token_price/{addresses}` | `/api/dust` (dust pricing and the "no active market" check), `/api/stocks` and the Blink card (tokenized stock prices) |
| Real names, symbols and logos for long-tail tokens | `GET /onchain/networks/solana/tokens/multi/{addresses}` | `/api/dust` |
| SOL price and 7-day price history for every stock token, in one call | `GET /coins/markets?ids=…&sparkline=true` | `/api/stocks` (the small price charts), and the Blink `POST` (converts "Buy $10" into an amount of SOL) |
| Reference price for each tokenized stock and the gold fund | `GET /rwas/markets?ids=…` | `/api/stocks` (the "Before you buy" comparison between the Solana price and CoinGecko's reference price) |

Both key types are supported and selected with `COINGECKO_API_TIER`:

| Tier | Base URL | Header |
| :--- | :--- | :--- |
| `demo` | `https://api.coingecko.com/api/v3` | `x-cg-demo-api-key` |
| `pro` (Analyst / Lite / Pro) | `https://pro-api.coingecko.com/api/v3` | `x-cg-pro-api-key` |

Why CoinGecko matters here: wallets usually cannot price obscure long-tail tokens. The onchain endpoints price a token by its Solana mint address, which is exactly what a dust scanner needs, and the same endpoint reports pool liquidity so the app can tell a token that can actually be sold from one that cannot.

---

## How Solana is used

- **Wallet connection.** Solana Wallet Adapter (`src/components/WalletProvider.tsx`) for standard Solana wallets such as Phantom and Solflare.
- **On-chain wallet scan.** `src/lib/solana.ts` reads the wallet's token accounts straight from a Solana RPC node, covering both the classic SPL Token program and Token-2022.
- **Swaps through Jupiter.** `src/lib/jupiter.ts` asks Jupiter's Swap API (`https://lite-api.jup.ag/swap/v1`, `/quote` then `/swap`) for a route and an unsigned transaction. The user's own wallet signs and sends it; the app never holds keys or funds.
- **Solana Actions / Blinks.**
  - `public/actions.json` maps `/stock/*` to `/api/actions/stock/*`.
  - `GET /api/actions/stock/[symbol]` returns the card: title with the live price, description, icon and the buy buttons.
  - `POST /api/actions/stock/[symbol]?amountUsd=10` with `{ "account": "<wallet address>" }` returns `{ type: "transaction", transaction, message }`, a ready-to-sign SOL to tokenized stock swap.
  - `OPTIONS` and every response carry the Actions CORS headers plus `X-Action-Version` and `X-Blockchain-Ids` (Solana mainnet).
  - Amounts are limited to $1 to $1,000 and the wallet address is validated before anything is built.

---

## Setup: from clone to running

Requirements: Node.js 18.18 or newer, and a CoinGecko API key (the free Demo key works: <https://www.coingecko.com/en/api>).

```bash
git clone <repo-url>   # TODO: replace with the public repository URL
cd DustStock
npm install
cp .env.example .env.local
```

Edit `.env.local`:

| Variable | Required | What it is |
| :--- | :--- | :--- |
| `COINGECKO_API_KEY` | yes | Your CoinGecko API key. Server-side only. |
| `COINGECKO_API_TIER` | yes | `demo` for a free Demo key, `pro` for Analyst / Lite / Pro keys. |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | yes | A Solana mainnet RPC URL. `https://api.mainnet-beta.solana.com` works for a quick try but is heavily rate-limited; a dedicated RPC provider is recommended for wallet scans. |
| `NEXT_PUBLIC_APP_URL` | yes | Public URL of the app, e.g. `http://localhost:3000` locally or your deployed `https://` URL. Used for share links, Blink URLs and social preview images. |
| `JUPITER_API_BASE` | no | Override for the Jupiter Swap API base URL. Defaults to `https://lite-api.jup.ag/swap/v1`. |
| `JUPITER_API_KEY` | no | Jupiter API key, only needed if you point `JUPITER_API_BASE` at a keyed Jupiter endpoint. |

Then:

```bash
npm run dev
```

Open <http://localhost:3000> and switch on **Demo Wallet**.

For a production build: `npm run build && npm start`. To deploy, import the repository into Vercel and add the same environment variables there (set `NEXT_PUBLIC_APP_URL` to the deployed URL).

---

## How to test a Blink on dial.to

Blink clients need a public `https://` URL, so use the deployed app (or a tunnel to your local server).

1. Open:
   `https://dial.to/?action=solana-action:https://<deployed-domain>/api/actions/stock/NVDAx`
   Swap `NVDAx` for `SPYx`, `AAPLx`, `TSLAx`, `METAx`, `GLDx` or `USDC`.
2. You should see the DustStock card with the live price and the `Buy $5`, `Buy $10`, `Buy $25` and custom amount buttons.
3. Connect a wallet on dial.to and press a button. Your wallet shows the swap for approval. Nothing is sent until you approve it.

Quick checks from a terminal:

```bash
# Discovery file, must be served with Access-Control-Allow-Origin: *
curl -i https://<deployed-domain>/actions.json

# The card
curl -i https://<deployed-domain>/api/actions/stock/NVDAx

# A ready-to-sign transaction for a $5 purchase
curl -i -X POST "https://<deployed-domain>/api/actions/stock/NVDAx?amountUsd=5" \
  -H "Content-Type: application/json" \
  -d '{"account":"<your wallet address>"}'
```

The shareable page `https://<deployed-domain>/stock/NVDAx` maps to the same Action through `actions.json`.

---

## Data integrity

Hackathon rules disqualify fabricated results, and a money app should not guess anyway. So:

- **There are no fallback, sample or hardcoded prices anywhere in the app.** Every price shown is a live CoinGecko value, or it is not shown.
- **If CoinGecko cannot be reached (or no API key is set), the app says so** in plain words instead of filling the screen with numbers.
- **A Blink purchase is refused if the live SOL price is unavailable.** The app will not guess how much SOL equals "$10".
- **If a token has no working market, the app tells you** rather than building a swap that would fail.
- **Demo Wallet uses real Solana tokens priced live** and real swap quotes from Jupiter, but it only previews: no transaction is created or sent in demo mode.
- Swap estimates come from Jupiter at the moment of the quote. The final amount can differ slightly; your wallet shows the exact transaction before you approve it.

Tokenized stocks are issued by third parties and track the price of the underlying asset; holding one is not the same as holding the share itself. Nothing in this app is financial advice.

---

## Screenshots

> **TODO before submission:** add 3 to 4 screenshots or GIFs here.
>
> - TODO: Demo Wallet scan with priced leftovers
> - TODO: Sweep preview into a tokenized stock
> - TODO: 24/7 market section
> - TODO: Blink card on dial.to

---

## Project layout

```text
src/lib/coingecko.ts                         CoinGecko client (server only)
src/lib/solana.ts                            Wallet scan, dust classification, market hours
src/lib/jupiter.ts                           Jupiter quote + swap transaction builder
src/lib/tokens.ts                            Curated list of tokenized assets (mint addresses)
src/lib/types.ts                             Shared types between server and UI
src/app/api/dust/route.ts                    Scan + price a wallet (or the Demo Wallet)
src/app/api/stocks/route.ts                  Live tokenized stock prices
src/app/api/swap/route.ts                    Quote / build a swap
src/app/api/actions/stock/[symbol]/route.ts  Solana Action (Blink) endpoint
src/app/stock/[symbol]/page.tsx              Shareable page per asset
public/actions.json                          Solana Actions discovery file
```

---

## Attribution

Price and market data powered by [CoinGecko API](https://www.coingecko.com/en/api). Swaps are routed through [Jupiter](https://jup.ag). DustStock is an independent hackathon project and is not affiliated with CoinGecko, Jupiter, Superteam or any token issuer.
