<p align="center">
  <img src="public/icon-512.png" alt="DustStock" width="96" height="96" />
</p>

# DustStock

**Turn the forgotten leftover tokens in your Solana wallet into tokenized stocks and gold, in a few clicks.**
Tokenized stocks trade on Solana 24/7, even when Wall Street is closed, and every one of them can be shared as a one-click "Buy" link (a Solana Blink).

Built for **Long Tail: A CoinGecko API Hackathon on Solana** (Superteam × CoinGecko API), **Consumer Apps** track.

| | |
| :--- | :--- |
| Live app | https://duststock.mrnetwork.tech |
| Demo video (2:57) | https://x.com/encrypt_wizard/status/2132747200010518989 |
| Example Blink | https://duststock.mrnetwork.tech/stock/NVDAx |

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
- **One-click share links (Solana Blinks).** Every asset has a shareable page at `/stock/<symbol>` with a "Buy $5 / $10 / $25 / other amount" card that works with the visitor's own wallet, and `/sweep/<symbol>` does the same for a sweep. DustStock shows these cards itself, so the links do not depend on any outside viewer. Apps that support Solana Actions can show the same cards in place.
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
  - **Wallets tested with real trades (15 Dec 2026):** Phantom and Solflare, both on `duststock.mrnetwork.tech`. The older `duststock.vercel.app` address still works in Phantom, but Solflare's site scanner blocks approvals there ("Scam site detected"), so use the `mrnetwork.tech` address with Solflare.
- **On-chain wallet scan.** `src/lib/solana.ts` reads the wallet's token accounts straight from a Solana RPC node, covering both the classic SPL Token program and Token-2022.
- **Swaps through Jupiter.** `src/lib/jupiter.ts` asks Jupiter's Swap API (`https://lite-api.jup.ag/swap/v1`, `/quote` then `/swap`) for a route and an unsigned transaction. The user's own wallet signs and sends it; the app never holds keys or funds. A sweep asks for one approval per coin by default; ticking "Approve all at once" asks the wallet once for every trade, and each coin is still its own trade.
- **Solana Actions / Blinks.**
  - `public/actions.json` maps `/stock/*` to `/api/actions/stock/*` and `/sweep/*` to `/api/actions/sweep/*`.
  - The pages `/stock/<symbol>` and `/sweep/<symbol>` show the cards with DustStock's own small Actions client (`src/components/app/ActionCard.tsx`): it reads the card, asks for the transaction, lets the wallet sign it, and follows `links.next` to the next card. It only ever calls this site's own `/api/actions/...` addresses.
  - `GET /api/actions/stock/[symbol]` returns the card: title with the live price, description, icon and the buy buttons.
  - `POST /api/actions/stock/[symbol]?amountUsd=10` with `{ "account": "<wallet address>" }` returns `{ type: "transaction", transaction, message }`, a ready-to-sign SOL to tokenized stock swap.
  - `OPTIONS` and every response carry the Actions CORS headers plus `X-Action-Version` and `X-Blockchain-Ids` (Solana mainnet).
  - Amounts are limited to $1 to $1,000 and the wallet address is validated before anything is built.
- **Sweep Blink (a second Action that does the sweep itself).**
  - `GET /api/actions/sweep/[symbol]` returns a card with one button, "Sweep my coins". It cannot know the wallet yet, so it shows no amounts.
  - `POST /api/actions/sweep/[symbol]` with `{ "account": "<wallet address>" }` scans that wallet on the server with the same code as `/api/dust` (`src/lib/dust-scan.ts`), picks the most valuable sweepable coin and returns one ready-to-sign swap of that coin into the chosen stock.
  - A Blink signs one transaction at a time, so the response uses the Actions spec's action chaining: `links.next` is a `post` callback. After each swap the callback returns a card that names the next coin, and at the end a `completed` card.
  - A coin is only called "swapped" after the server reads that transaction from Solana and sees that your wallet signed it, it succeeded, the coin went down and the stock went up (`src/lib/swap-verify.ts`). Anything else is reported as "could not confirm".
  - Each later step swaps exactly the coin its card named. If that coin can no longer be swapped at a fair price, the step is refused; another coin is never put in its place.
  - Same safety rules as the in-app sweep: only coins classed as sweepable, the price-impact cap, Jupiter's dynamic slippage with a 3% ceiling, a capped priority fee, and a coin is skipped if the quote would keep less than 90% of its CoinGecko value. If CoinGecko has no live price for the coin or for the stock, nothing is built.
  - Always left alone (in the app and in the Blink): SOL, digital dollars (USDC, USDT, PYUSD, USDS), tokenized stocks (any xStock), staked SOL (JitoSOL, mSOL, bSOL, JupSOL, INF) and any coin worth more than $25.
  - Limits that protect the CoinGecko quota: 3 wallet scans per minute and 12 per hour per visitor, at most 59 coins priced per scan (with the stock that is 60 addresses, 2 CoinGecko calls on the Demo tier), at most 6 coins swept per visit, and one shared budget of 24 worst-case CoinGecko calls per minute across all visitors. The steps after the first carry a signed list of the coins already found, so they reprice only those few coins from the cache instead of scanning the wallet again. A sweep link stops working 30 minutes after it started.

---

## Setup: from clone to running

Requirements: Node.js 18.18 or newer, and a CoinGecko API key (the free Demo key works: <https://www.coingecko.com/en/api>).

```bash
git clone https://github.com/mrnetwork0001/DustStock.git
cd DustStock
npm install
cp .env.example .env.local
```

Edit `.env.local`:

| Variable | Required | What it is |
| :--- | :--- | :--- |
| `COINGECKO_API_KEY` | yes | Your CoinGecko API key. Server-side only. |
| `COINGECKO_API_TIER` | yes | `demo` for a free Demo key, `pro` for Analyst / Lite / Pro keys. |
| `SOLANA_RPC_URL` | yes | A Solana mainnet RPC URL, kept on the server (the browser goes through `/api/rpc`, so a provider key is never public). `https://api.mainnet-beta.solana.com` works for a quick try but is heavily rate-limited; a dedicated RPC provider is recommended for wallet scans. |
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

## How to test a Blink

DustStock shows its own Blinks, so all you need is the page link. It works the same on the deployed app and on `http://localhost:3000`.

1. Open:
   `https://duststock.mrnetwork.tech/stock/NVDAx`
   Swap `NVDAx` for `SPYx`, `AAPLx`, `TSLAx`, `METAx`, `GLDx` or `USDC`.
2. You should see the DustStock card with the live price and the `Buy $5`, `Buy $10`, `Buy $25` and custom amount buttons.
3. Press a button. If no wallet is connected yet, the wallet picker opens first. Then the card shows what the swap is, and your wallet shows it for approval. Nothing is sent until you approve it.

Optional second viewer, when available: Dialect's `dial.to` can show the same Action from a public `https://` URL at
`https://dial.to/?action=solana-action:https://duststock.mrnetwork.tech/api/actions/stock/NVDAx`.
It is an outside service and is sometimes offline; DustStock does not depend on it.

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

For apps and wallets that understand Solana Blinks, the page `https://<deployed-domain>/stock/NVDAx` maps to the same Action through `actions.json`.

### The Sweep Blink

1. Open:
   `https://duststock.mrnetwork.tech/sweep/NVDAx`
   Swap `NVDAx` for `SPYx`, `AAPLx`, `TSLAx`, `METAx` or `GLDx`. (Optional second viewer, when available: `https://dial.to/?action=solana-action:https://duststock.mrnetwork.tech/api/actions/sweep/NVDAx`.)
2. You should see the card "Sweep your forgotten coins into NVIDIA xStock (NVDAx)" with one button, `Sweep my coins`.
3. Connect a wallet that holds a few small leftover coins (each worth between $0.50 and $25) and press the button. Your wallet shows one swap, for your most valuable small coin. Nothing is sent until you approve it.
4. After that swap confirms, the card changes to the next coin (`Sweep <coin>`). Approve as many as you like, or stop at any time. If you decline a swap in your wallet, nothing is sent and the same button lets you try again. When there is nothing left, the card ends with a plain summary: which swaps were checked on Solana, which could not be confirmed, and which coins were skipped.
5. A wallet with nothing to sweep gets a plain message instead of a transaction, and nothing is sent.

Quick checks from a terminal:

```bash
# The card
curl -i https://<deployed-domain>/api/actions/sweep/NVDAx

# Scan the wallet and get one ready-to-sign swap, plus links.next for the following step
curl -i -X POST "https://<deployed-domain>/api/actions/sweep/NVDAx" \
  -H "Content-Type: application/json" \
  -d '{"account":"<your wallet address>"}'
```

Wallet scans through this link are limited to 3 per minute per visitor, so wait a minute if you see "You're going a little fast".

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

**Demo wallet: every leftover priced, and what it would become**

![The sweeper in demo mode: five leftover coins priced by CoinGecko, about to become S&P 500 xStock](docs/screenshots/sweeper.png)

**A real sweep on Solana mainnet (15 Dec 2026): Bonk into NVIDIA xStock, with its receipt**

![The receipt after a real mainnet sweep](docs/screenshots/real-sweep-receipt.png)

[View this transaction on Solscan](https://solscan.io/tx/2pjkjxHQ2a2ipNDnn5Q8XKTzYTWSXm9ApwdABWpGf4Go73qgz4CGC6RRGHR3ovZrWFTtHtB4UQz5P5bbUEipD9Mi)

**The market: each stock's price on Solana next to CoinGecko's reference price**

![The market section with live prices, reference prices and available liquidity](docs/screenshots/market.png)

**A share link (Blink) page, and the phone layout**

![The Buy NVIDIA xStock Blink page](docs/screenshots/blink_stock.png)

<img src="docs/screenshots/phone.png" alt="DustStock on a phone" width="320" />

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
src/app/api/actions/sweep/[symbol]/route.ts  Sweep Blink: chained Action, one swap per coin
src/app/stock/[symbol]/page.tsx              Shareable page per asset
public/actions.json                          Solana Actions discovery file
```

---

## Attribution

Price and market data powered by [CoinGecko API](https://www.coingecko.com/en/api). Swaps are routed through [Jupiter](https://jup.ag). DustStock is an independent hackathon project and is not affiliated with CoinGecko, Jupiter, Superteam or any token issuer.
