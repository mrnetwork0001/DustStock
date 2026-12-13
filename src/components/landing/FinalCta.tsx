import { CtaButtons } from "./CtaButtons";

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
      className="mt-16 rounded-3xl bg-zinc-950 px-6 py-10 text-center sm:px-10 sm:py-12"
    >
      <h2
        id="final-cta-title"
        className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
      >
        See what your leftover coins could become
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
        Look around with the demo wallet - nothing is sent - or connect your
        own to see what&apos;s really in there.
      </p>
      <CtaButtons
        tone="dark"
        className="mt-6 justify-center"
        connected={connected}
        onDemo={onDemo}
        onConnect={onConnect}
      />
    </section>
  );
}
