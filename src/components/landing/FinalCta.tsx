import { Reveal, Words } from "../motion/Reveal";
import { CtaButtons } from "./CtaButtons";
import { LogoMark } from "./LogoMark";

export function FinalCta({
  connected,
  onDemo,
  onConnect,
}: {
  connected: boolean;
  onDemo: () => void;
  onConnect: () => void;
}) {
  return (
    <section
      aria-labelledby="final-cta-title"
      className="final-cta panel spotlight logo-hover mt-24 overflow-hidden px-6 py-16 text-center sm:mt-32 sm:px-10 sm:py-24"
    >
      <Reveal className="flex justify-center">
        <LogoMark size={44} />
      </Reveal>
      <h2
        id="final-cta-title"
        className="mx-auto mt-8 max-w-3xl font-display text-4xl font-normal leading-[1.05] tracking-[-0.02em] text-bone sm:text-6xl"
      >
        <Words
          text="See what your leftover coins could become"
          italic="could become"
          italicClassName="accent-italic text-lime"
        />
      </h2>
      <Reveal as="p" className="mx-auto mt-5 max-w-md text-base leading-relaxed text-mute">
        Look around with the demo wallet (nothing is sent) or connect your
        own to see what&apos;s really in there.
      </Reveal>
      <Reveal index={1}>
        <CtaButtons
          className="mt-9 justify-center"
          connected={connected}
          onDemo={onDemo}
          onConnect={onConnect}
        />
      </Reveal>
    </section>
  );
}
