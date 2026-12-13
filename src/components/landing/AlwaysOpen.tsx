import { SectionHeading } from "./SectionHeading";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOTS = 48; // half-hours in a day
// NYSE regular session, New York time: 9:30am–4:00pm, Monday to Friday.
const OPEN_SLOT = 19; // 9:30am
const CLOSE_SLOT = 32; // 4:00pm (exclusive)
const NYSE_HOURS_PER_WEEK = ((CLOSE_SLOT - OPEN_SLOT) / 2) * 5; // 32.5
const HOURS_PER_WEEK = 7 * 24; // 168
const NYSE_SHARE = Math.round((NYSE_HOURS_PER_WEEK / HOURS_PER_WEEK) * 100); // 19

function WeekGrid({
  label,
  isOpen,
  openClass,
}: {
  label: string;
  isOpen: (day: number, slot: number) => boolean;
  openClass: string;
}) {
  return (
    <div role="img" aria-label={label} className="space-y-1">
      {DAYS.map((day, d) => (
        <div key={day} className="flex items-center gap-2">
          <span className="w-8 shrink-0 text-[11px] font-medium text-zinc-500">
            {day}
          </span>
          <div
            className="grid h-3.5 flex-1 gap-px overflow-hidden rounded-sm sm:h-4"
            style={{ gridTemplateColumns: `repeat(${SLOTS}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: SLOTS }).map((_, s) => (
              <span
                key={s}
                className={isOpen(d, s) ? openClass : "bg-zinc-200/80"}
              />
            ))}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-2" aria-hidden="true">
        <span className="w-8 shrink-0" />
        <div className="flex flex-1 justify-between text-[10px] text-zinc-400">
          <span>12am</span>
          <span>6am</span>
          <span>12pm</span>
          <span>6pm</span>
          <span>12am</span>
        </div>
      </div>
    </div>
  );
}

export function AlwaysOpen() {
  return (
    <section aria-labelledby="always-open-title" className="mt-16">
      <SectionHeading
        id="always-open-title"
        eyebrow="Any hour, any day"
        title="Open when Wall Street isn't"
      >
        The New York Stock Exchange is open {NYSE_HOURS_PER_WEEK} of the{" "}
        {HOURS_PER_WEEK} hours in a week - about {NYSE_SHARE}%. Stock tokens on
        Solana can be traded during all of them.
      </SectionHeading>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-semibold text-zinc-900">
              New York Stock Exchange
            </h3>
            <span className="text-xs text-zinc-500">
              {NYSE_HOURS_PER_WEEK} hrs a week, regular hours
            </span>
          </div>
          <WeekGrid
            label={`Weekly calendar: the New York Stock Exchange is open ${NYSE_HOURS_PER_WEEK} of ${HOURS_PER_WEEK} hours, on weekdays from 9:30am to 4:00pm New York time`}
            isOpen={(d, s) => d < 5 && s >= OPEN_SLOT && s < CLOSE_SLOT}
            openClass="bg-zinc-800"
          />
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 sm:p-5">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-semibold text-zinc-900">
              Stock tokens on Solana
            </h3>
            <span className="text-xs text-emerald-700">
              {HOURS_PER_WEEK} hrs a week
            </span>
          </div>
          <WeekGrid
            label={`Weekly calendar: stock tokens on Solana can be traded all ${HOURS_PER_WEEK} hours of the week`}
            isOpen={() => true}
            openClass="bg-emerald-500"
          />
        </div>
      </div>

<p className="mt-3 max-w-prose text-xs leading-relaxed text-zinc-500">
        Regular hours are 9:30am–4:00pm New York time, Monday to Friday
        (holidays not shown). While the stock market is closed a
        token&apos;s price can drift, which is why each card shows how it
        compares with CoinGecko&apos;s reference price.
      </p>
    </section>
  );
}
