# DustStock demo film

A 2:57 film made with [Remotion](https://www.remotion.dev) for **Long Tail: A CoinGecko API Hackathon on Solana** (Consumer Apps). Order: the problem, why Solana, why the CoinGecko API, why DustStock (the product on the live site), the close.

Deliverables (in `out/`, not committed): `draft.mp4` (half scale), `duststock-demo-1080p.mp4`, `duststock-demo-4k.mp4`, `duststock-thumbnail.png`, contact sheets `sheet1.png` to `sheet4.png`. YouTube title, description and chapters: `youtube.txt`.

## What is real

Every figure on screen or spoken was read from the live site or its API on 15 Dec 2026, from a public record, or from this repository. Nothing is typed in by hand: the scenes read `data/*.json` and the recordings.

- **The problem (scene `problem`): one real wallet scan.** `GET https://duststock.vercel.app/api/dust?address=86xC...2MMY` at 2026-12-15 06:03:56 UTC, saved as counts in `data/scan-summary.json`. The address is the one `toly.sol` resolves to in the Solana Name Service (read the same day through `sdk-proxy.sns.id/resolve/toly`), a wallet its owner publishes. On screen it is shown shortened, without a name. Result: 867 different coins; DustStock priced the first 300 (its cap per scan); 12 can be sold, worth $57.77; 277 cannot or are not worth it (232 no active market, 38 worth less than the fee, 7 almost nobody trading); 14 left alone (10 larger holdings, 1 digital dollar, 3 tokenized stocks); 564 beyond the cap, not checked. The 867 dots are one per coin. A well-known wallet receives many unrequested coins, so it is an extreme case; the narration says only that it is a real, public wallet.
- **$TZU (scene `coingecko`):** one of the 7 thinly traded coins in that scan. Value at CoinGecko's quoted price $7,160,121.55; total pool liquidity $0.09; the app's own reason, quoted: "Almost nobody is trading this token, so it can't be sold reliably."
- **The network fee (scene `solana`):** base fee 5,000 lamports per signature (Solana docs, `core/fees/fee-structure`, read 15 Dec 2026 from the docs' source); priority fee capped at 100,000 lamports by `src/lib/jupiter.ts` (`MAX_PRIORITY_FEE_LAMPORTS`); so at most 0.000105 SOL per trade, which is $0.0058 at SOL $55.03 (CoinGecko, from `/api/stocks` at 06:04:40 UTC, `data/stocks.json`). The one-time account deposit of about 0.002 SOL is stated on screen, as the app states it.
- **"Wall Street is closed" (scene `solana`):** the live market section at 06:09 UTC (01:09 in New York), with the site's own status line.
- **The Blink pages (scene `solana`):** recordings of `https://duststock.vercel.app/stock/NVDAx` and `/sweep/NVDAx` on 15 Dec 2026. No wallet was connected and no button's transaction was built.
- **The CoinGecko endpoints (scene `coingecko`):** the four paths in `src/lib/coingecko.ts`. Values shown with them: Bonk's price, 24h change and pool liquidity, and the five demo coins' names (`/api/dust?demo=true` at 06:04 UTC, `data/demo.json`); NVDAx $124.95 against CoinGecko's NVDA reference $124.27, +0.55%, and its 7-day sparkline (`/api/stocks` at 06:04:40 UTC, `data/stocks.json`).
- **The product (scenes `scan`, `choose`, `sweep`, `market`):** headless Chrome recordings of the live site at 06:09 UTC (1600x900, device scale 2; the phone at 390x844, device scale 3), in the app's **demo wallet**: real tokens, live CoinGecko prices, real Jupiter quotes, pretend balances. Every such shot carries the demo label. Figures in frame: 5 coins, $20.06; split 70/30 into 0.1107 NVDAx and 0.0184 GLDx.
- **The real sweep (scene `sweep`, third shot):** the owner's own screen recording of 15 Dec 2026 on `duststock.mrnetwork.tech`, Solflare wallet, Solana mainnet: 347,285.79 BONK into 0.0049 NVDAx, transaction `2pjkjxHQ2a2ipNDnn5Q8XKTzYTWSXm9ApwdABWpGf4Go73qgz4CGC6RRGHR3ovZrWFTtHtB4UQz5P5bbUEipD9Mi` (07:21:54 UTC), with the receipt the app showed. The clip is cropped (the header row is cut off) and played at up to 1.5x; nothing in it is edited. The approval steps before it remain an illustration, labelled as one. The line "or all at once" refers to the app's optional "Approve all at once" choice (`signBatch` in `src/components/swap.ts`).
- **The safety rules (scene `safety`):** from the code. Unticking below 90% of value: `MIN_VALUE_KEPT = 0.9` in `src/components/DustSweeper.tsx`. Never swept: `classifyTokenStatus` in `src/lib/solana.ts`. "No DustStock fee" and "You approve every trade": the site's own statements; swaps are built unsigned by Jupiter and signed in the user's wallet. The unticking row is an illustration, labelled.
- **The address:** the footage was recorded on `duststock.vercel.app` on 15 Dec 2026, and its address bars show that. The site has since moved to its own domain, so the end card, thumbnail and closing line give `duststock.mrnetwork.tech`. Both addresses serve the same deployment.
- **Attribution:** "Powered by CoinGecko API" (wording from CoinGecko's attribution guide) is in every shot that shows CoinGecko data, either in the recording or set beside it, and on the end card.
- **Logos:** DustStock's own mark, redrawn from `public/icon.svg` with the same geometry, plus the official CoinGecko and Solana logos (`public/logos/`): CoinGecko's from its brand kit, Solana's from solana.com's branding folder. They sit above the two "Why" title cards, beside each "Powered by CoinGecko API" line, and in the end card and thumbnail credits. They are never stretched or recoloured, except that Solana's wordmark is set dark on the light title card. Jupiter and the stock issuers are named in type.
- **Narration, music, sound:** ElevenLabs. Narrator: Daniel. Score: ElevenLabs Music, one track. Effects: the ten clips in `public/audio/sfx/` were made with ElevenLabs sound generation for the owner's earlier film and reused.
- **Design rules:** one idea per shot, one short sentence and one object, cuts on the spoken word, real assets only, every sound has a visible cause, stills before renders; DustStock's own palette and type (`src/theme.ts`). The character is the sand speck: specks fall, become one dot per coin, and at the end settle into one solid lime block.

## Build it

The ElevenLabs key is read at runtime from `~/.config/elevenlabs/.env` and never stored here.

```
npm install
npm run vo && npm run timing && npm run music && npm run timing   # narration, word timing, score
npm run capture && BLINK=1 npm run capture && PHONE=1 npm run capture && npm run encode   # live footage: 4 page loads, reads only
npm run stills -- 100 1002 2128 && node scripts/sheets.mjs         # check stills and contact sheets
npm run draft                                                      # half-scale check render
npm run render1080 && npm run finish && npm run poster             # 1080p at -14 LUFS, thumbnail
npm run render4k && npm run finish4k                               # 4K master
```

`script.json` holds every spoken line (`say` spells a word the way it is pronounced). `src/timing.json` places each word on the frame it is spoken, and the scenes cut on those words. `data/` holds what the live API returned at capture time; re-capturing changes the prices in the footage, so refresh `data/` in the same minute (`/api/stocks`, `/api/dust?demo=true`).
