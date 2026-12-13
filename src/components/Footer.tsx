import { CoinGeckoAttribution } from "./Attribution";

export function Footer() {
  return (
    <footer className="mt-16 border-t border-zinc-200 bg-white">
      <div className="page-container space-y-3 px-4 py-6 text-xs text-zinc-500 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            Built for{" "}
            <span className="font-semibold text-zinc-800">
              Long Tail: A CoinGecko API Hackathon on Solana
            </span>{" "}
            (Consumer Apps)
          </div>
          <CoinGeckoAttribution />
        </div>
        <p className="max-w-prose leading-relaxed text-zinc-400">
          Tokenized stocks and gold are issued by third parties, not by
          DustStock, and their availability varies by country. Prices can
          differ from the real asset. Nothing here is financial advice.
        </p>
      </div>
    </footer>
  );
}
