/** dial.to link that renders this app's Solana Action for a stock as a shareable "Blink". */
export function blinkUrl(symbol: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `https://dial.to/?action=solana-action:${encodeURIComponent(
    `${origin}/api/actions/stock/${symbol}`
  )}`;
}

/** dial.to link for the "Sweep your forgotten coins into <stock>" Blink (one swap per coin, chained). */
export function sweepBlinkUrl(symbol: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `https://dial.to/?action=solana-action:${encodeURIComponent(
    `${origin}/api/actions/sweep/${symbol}`
  )}`;
}
