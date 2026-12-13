import { Label, Reveal } from "../motion/Reveal";

const STEPS = [
  {
    title: "Scan",
    body: "We find the small forgotten coins in your wallet and show what each is worth today.",
  },
  {
    title: "Pick what to own",
    body: "Choose Apple, NVIDIA, the S&P 500, gold or plain dollars, and see what you'd get.",
  },
  {
    title: "Approve",
    body: "You confirm each trade in your own wallet. Nothing moves without your say-so.",
  },
];

/** The marker on the rail for each step: loose dust, dust gathering, one solid block. */
function StepGlyph({ step }: { step: number }) {
  if (step === 0) {
    return (
      <svg viewBox="0 0 44 24" width="44" height="24" aria-hidden="true" className="fill-dust">
        <circle cx="5" cy="15" r="2.2" />
        <circle cx="13" cy="6" r="1.6" opacity="0.7" />
        <circle cx="19" cy="17" r="2.6" />
        <circle cx="27" cy="8" r="2" opacity="0.85" />
        <circle cx="33" cy="18" r="1.5" opacity="0.6" />
        <circle cx="39" cy="10" r="2.3" />
      </svg>
    );
  }
  if (step === 1) {
    return (
      <svg viewBox="0 0 44 24" width="44" height="24" aria-hidden="true">
        <g className="fill-dust">
          <circle cx="6" cy="12" r="1.6" opacity="0.6" />
          <circle cx="14" cy="8" r="2.2" />
          <circle cx="15" cy="16" r="2.2" />
          <circle cx="21" cy="12" r="2.4" />
        </g>
        <rect x="26" y="5" width="14" height="14" rx="3" className="fill-lime" opacity="0.55" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 44 24" width="44" height="24" aria-hidden="true">
      <rect x="13" y="3" width="18" height="18" rx="4" className="fill-lime" />
    </svg>
  );
}

export function HowItWorks() {
  return (
    <section aria-labelledby="how-it-works" className="mt-24 sm:mt-32">
      <Label as="h2" id="how-it-works" rule={false}>
        How it works
      </Label>

      <div className="rail-wrap mt-8">
        {/* The rail itself: one line that draws left to right behind the markers. */}
        <Reveal kind="line" aria-hidden="true" className="rail-line" />
        <ol className="rail">
        {STEPS.map((step, i) => (
          <Reveal as="li" key={step.title} index={i * 2 + 1} className="rail-step">
            <span className="rail-marker">
              <StepGlyph step={i} />
            </span>
            <div className="flex items-start gap-5 md:block">
              <span
                aria-hidden="true"
                className="font-display text-7xl font-light italic leading-[0.8] text-bone/25 md:block md:text-[7rem]"
              >
                {i + 1}
              </span>
              <div className="md:mt-6">
                <h3 className="font-display text-2xl leading-tight text-bone">
                  {step.title}
                </h3>
                <p className="mt-2 max-w-xs text-sm leading-relaxed text-mute">
                  {step.body}
                </p>
              </div>
            </div>
          </Reveal>
        ))}
        </ol>
      </div>
    </section>
  );
}
