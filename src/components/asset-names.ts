/**
 * Everyday names for the things coins can be converted into. Display strings only.
 *
 * `title` stands on its own (a tile or a chip): "S&P 500", "NVIDIA", "Gold fund".
 * `inSentence` reads naturally inside a sentence: "into the S&P 500", "$21.67 of gold".
 */
const NAMES: Record<string, { title: string; inSentence: string }> = {
  SPYx: { title: "S&P 500", inSentence: "the S&P 500" },
  NVDAx: { title: "NVIDIA", inSentence: "NVIDIA" },
  AAPLx: { title: "Apple", inSentence: "Apple" },
  TSLAx: { title: "Tesla", inSentence: "Tesla" },
  METAx: { title: "Meta", inSentence: "Meta" },
  GLDx: { title: "Gold fund", inSentence: "gold" },
  USDC: { title: "US dollars", inSentence: "US dollars" },
};

/** An unknown token falls back to its own name without the "xStock" suffix, then its symbol. */
function fallback(symbol: string, name?: string | null): string {
  const cleaned = (name ?? "").replace(/\s*xStock\s*$/i, "").trim();
  return cleaned || symbol;
}

/** Name for a tile or chip, e.g. "S&P 500". */
export function assetTitle(symbol: string, name?: string | null): string {
  return NAMES[symbol]?.title ?? fallback(symbol, name);
}

/** Name for the middle of a sentence, e.g. "the S&P 500", "gold". */
export function assetNameInSentence(symbol: string, name?: string | null): string {
  return NAMES[symbol]?.inSentence ?? fallback(symbol, name);
}
