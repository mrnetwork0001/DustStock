import { CoinGeckoAttribution } from "../Attribution";
import { Reveal } from "../motion/Reveal";
import { SectionHeading } from "./SectionHeading";

const POINTS = [
  {
    title: "Skips coins that can't be sold",
    body: "So you don't pay a fee for a trade that won't work.",
  },
  {
    title: "Leaves larger holdings alone",
    body: "Only small leftovers are ever offered for converting.",
  },
  {
    title: "Shows what you'll get first",
    body: "The amount comes from a live trade quote, before you approve.",
  },
  {
    title: "Clear about its sources",
    body: "Prices from CoinGecko, trades via Jupiter, and you approve everything in your own wallet.",
  },
];

/** Safety points as a ruled list beside the heading (not cards). */
export function SafetyCards() {
  return (
    <section
      aria-labelledby="safety-title"
      className="mt-24 grid gap-x-16 gap-y-10 sm:mt-32 lg:grid-cols-12"
    >
      <div className="lg:col-span-5">
        <div className="lg:sticky lg:top-28">
          <SectionHeading
            id="safety-title"
            eyebrow="Safety"
            title="Safe to try, clear about its numbers"
            italic="clear about its numbers"
          >
            If a price can&apos;t be fetched you see a dash, never a guess.
          </SectionHeading>
          <Reveal className="mt-6">
            <CoinGeckoAttribution />
          </Reveal>
        </div>
      </div>

      <ol className="lg:col-span-7">
        {POINTS.map(({ title, body }, i) => (
          <li key={title} className="relative">
            <Reveal kind="line" index={i} aria-hidden="true" className="ruled-line" />
            <Reveal
              index={i}
              className="grid gap-x-6 gap-y-1 py-6 sm:grid-cols-[3rem_1fr] sm:py-7"
            >
              <span aria-hidden="true" className="num pt-1.5 text-xs text-faint">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="font-display text-2xl leading-snug text-bone">{title}</h3>
                <p className="mt-1.5 max-w-md text-sm leading-relaxed text-mute">{body}</p>
              </div>
            </Reveal>
          </li>
        ))}
        <li aria-hidden="true">
          <Reveal kind="line" index={POINTS.length} className="ruled-line" />
        </li>
      </ol>
    </section>
  );
}
