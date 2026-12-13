/** dial.to link that renders this app's Solana Action for a stock as a shareable "Blink". */
export function blinkUrl(symbol: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `https://dial.to/?action=solana-action:${encodeURIComponent(
    `${origin}/api/actions/stock/${symbol}`
  )}`;
}
