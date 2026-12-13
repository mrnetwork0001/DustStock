import { ChevronDown } from "lucide-react";
import { SectionHeading } from "./SectionHeading";

const FAQ = [
  {
    q: "What is \u201cdust\u201d?",
    a: "Small amounts of coins left over in your wallet - usually worth a few cents to a few dollars each - that are too fiddly to sell one at a time.",
  },
  {
    q: "Is this the real stock?",
    a: "No. It's a token issued by Backed (not by DustStock) that gives you price exposure, not shareholder rights such as voting. These tokens aren't available in every country - including the United States.",
  },
  {
    q: "Do you hold my money?",
    a: "No. Your coins stay in your own wallet, and you approve every single trade there.",
  },
  {
    q: "What does it cost?",
    a: "The Solana network fee for each trade, plus the trading price at that moment, which you see before you approve. DustStock adds no fee of its own. The first time you receive a given stock token, the network also charges a small one-time account deposit (about 0.002 SOL).",
  },
  {
    q: "Can I undo a sweep?",
    a: "No - once you approve a trade it is final. You can trade back whenever you like, at whatever the price is then.",
  },
  {
    q: "What's a Blink?",
    a: "A shareable link that lets someone buy a specific stock token in one click, using their own wallet. Press Share on any stock to copy its link.",
  },
];

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="mt-16 max-w-3xl">
      <SectionHeading id="faq-title" title="Questions, answered plainly" />
      <div className="mt-4 divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
        {FAQ.map((item) => (
          <details key={item.q} name="faq" className="group">
            <summary className="flex list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-sm font-semibold text-zinc-900 [&::-webkit-details-marker]:hidden">
              {item.q}
              <ChevronDown
                className="h-4 w-4 shrink-0 text-zinc-400 transition group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <p className="px-5 pb-4 text-sm leading-relaxed text-zinc-600">
              {item.a}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
