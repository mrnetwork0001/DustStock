const STEPS = [
  {
    title: "Scan",
    body: "We find the small forgotten coins in your wallet and show what each is worth today.",
  },
  {
    title: "Pick what you want to own",
    body: "Choose Apple, NVIDIA, the S&P 500, gold or plain dollars, and see what you'd get.",
  },
  {
    title: "Approve",
    body: "You confirm each trade in your own wallet - nothing moves without your say-so.",
  },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-it-works" className="mt-10">
      <h2
        id="how-it-works"
        className="text-xs font-semibold uppercase tracking-wide text-zinc-400"
      >
        How it works
      </h2>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3">
        {STEPS.map((step, i) => (
          <li
            key={step.title}
            className="flex gap-3 rounded-2xl border border-zinc-200 bg-white p-4"
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-bold text-emerald-700"
            >
              {i + 1}
            </span>
            <div>
              <div className="text-sm font-semibold text-zinc-900">
                {step.title}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
                {step.body}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
