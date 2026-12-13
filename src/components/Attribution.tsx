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
    <span className={`text-xs text-mute ${className}`}>
      Powered by{" "}
      <a
        href={COINGECKO_API_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="link-rule font-semibold text-bone"
      >
        CoinGecko API
      </a>
    </span>
  );
}
