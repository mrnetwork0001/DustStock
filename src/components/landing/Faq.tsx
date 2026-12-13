import { Reveal } from "../motion/Reveal";
import { SectionHeading } from "./SectionHeading";

const FAQ = [
  {
    q: "What is “dust”?",
    a: "Small amounts of coins left over in your wallet, usually worth a few cents to a few dollars each, that are too fiddly to sell one at a time.",
  },
  {
    q: "Is this the real stock?",
    a: "No. It's a token issued by Backed (not by DustStock) that gives you price exposure, not shareholder rights such as voting. These tokens aren't available in every country, including the United States.",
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
    a: "No. Once you approve a trade it is final. You can trade back whenever you like, at whatever the price is then.",
  },
  {
    q: "What's a Blink?",
    a: "A shareable link that lets someone buy a specific stock token in one click, using their own wallet. Press Share on any stock to copy its link.",
  },
];

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="mx-auto mt-24 max-w-3xl sm:mt-32">
      <SectionHeading
        id="faq-title"
        eyebrow="FAQ"
        title="Questions, answered plainly"
        italic="answered plainly"
      />
      <div className="mt-8">
        {FAQ.map((item, i) => (
          <Reveal key={item.q} index={i} className="faq-item">
            <details name="faq" className="group">
              <summary className="faq-summary">
                <span className="font-display text-xl leading-snug sm:text-2xl">
                  {item.q}
                </span>
                <span aria-hidden="true" className="faq-chevron">
                  <svg viewBox="0 0 16 16" width="16" height="16" fill="none">
                    <path
                      d="M3.5 6l4.5 4.5L12.5 6"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </summary>
              <p className="faq-answer max-w-2xl pb-6 pr-10 text-[15px] leading-relaxed text-mute">
                {item.a}
              </p>
            </details>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
