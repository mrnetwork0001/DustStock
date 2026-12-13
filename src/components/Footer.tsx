import { CoinGeckoAttribution } from "./Attribution";
import { LogoMark, Wordmark } from "./landing/LogoMark";

export function Footer() {
  return (
    <footer className="mt-24 border-t border-line sm:mt-32">
      <div className="page-container px-4 py-10 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <a
            href="#top"
            className="logo-hover flex items-center gap-2.5 rounded-xl"
            aria-label="DustStock, back to top"
          >
            <LogoMark size={24} />
            <Wordmark />
          </a>
          <CoinGeckoAttribution />
        </div>
        <span className="hairline mt-8" />
        <div className="mt-6 grid gap-4 text-xs leading-relaxed text-mute sm:grid-cols-2 sm:gap-10">
          <p>
            Built for{" "}
            <span className="font-semibold text-bone">
              Long Tail: A CoinGecko API Hackathon on Solana
            </span>{" "}
            (Consumer Apps)
          </p>
          <p>
            Tokenized stocks and gold are issued by third parties, not by
            DustStock, and their availability varies by country. Prices can
            differ from the real asset. Nothing here is financial advice.
          </p>
        </div>
      </div>
    </footer>
  );
}
