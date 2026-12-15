/**
 * Shareable link for a stock: this site's own page, which shows the "buy with SOL" card
 * (our Solana Action at /api/actions/stock/<symbol>) and runs it with the visitor's wallet.
 */
export function blinkUrl(symbol: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/stock/${encodeURIComponent(symbol)}`;
}

/**
 * Shareable link for "Sweep your leftover coins into <stock>": this site's own page for the
 * Action at /api/actions/sweep/<symbol> (one swap per coin, one approval each).
 */
export function sweepBlinkUrl(symbol: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/sweep/${encodeURIComponent(symbol)}`;
}
