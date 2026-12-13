/**
 * CoinGecko attribution, worded per https://brand.coingecko.com/resources/attribution-guide
 * ("Powered by CoinGecko API", linked to the API page). Covers both market and onchain data.
 */
export const COINGECKO_API_URL =
  "https://www.coingecko.com/en/api/?utm_source=duststock&utm_medium=referral";

export function CoinGeckoAttribution({
  className = "",
}: {
  className?: string;
}) {
  return (
    <span className={`text-xs text-zinc-500 ${className}`}>
      Powered by{" "}
      <a
        href={COINGECKO_API_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-emerald-700 underline-offset-2 hover:underline"
      >
        CoinGecko API
      </a>
    </span>
  );
}
