import { Ban, Eye, Layers, ShieldCheck } from "lucide-react";
import { CoinGeckoAttribution } from "../Attribution";
import { SectionHeading } from "./SectionHeading";

const CARDS = [
  {
    icon: Ban,
    title: "Skips coins that can't be sold",
    body: "So you don't pay a fee for a trade that won't work.",
  },
  {
    icon: ShieldCheck,
    title: "Leaves larger holdings alone",
    body: "Only small leftovers are ever offered for converting.",
  },
  {
    icon: Eye,
    title: "Shows what you'll get first",
    body: "The amount comes from a live trade quote, before you approve.",
  },
  {
    icon: Layers,
    title: "Clear about its sources",
    body: "Prices from CoinGecko, trades via Jupiter, and you approve everything in your own wallet.",
  },
];

export function SafetyCards() {
  return (
    <section aria-labelledby="safety-title" className="mt-16">
      <SectionHeading
        id="safety-title"
        title="Safe to try, clear about its numbers"
      >
        If a price can&apos;t be fetched you see a dash, never a guess.
      </SectionHeading>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {CARDS.map(({ icon: Icon, title, body }) => (
          <li
            key={title}
            className="rounded-2xl border border-zinc-200 bg-white p-5"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <h3 className="mt-3 text-sm font-semibold text-zinc-900">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-zinc-600">{body}</p>
          </li>
        ))}
      </ul>
      <CoinGeckoAttribution className="mt-3 block" />
    </section>
  );
}
