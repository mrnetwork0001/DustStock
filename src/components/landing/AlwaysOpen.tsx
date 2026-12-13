import type { CSSProperties } from "react";
import { CountUp } from "../motion/CountUp";
import { Reveal } from "../motion/Reveal";
import { SectionHeading } from "./SectionHeading";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOTS = 48; // half-hours in a day
// NYSE regular session, New York time: 9:30am to 4:00pm, Monday to Friday.
const OPEN_SLOT = 19; // 9:30am
const CLOSE_SLOT = 32; // 4:00pm (exclusive)
const NYSE_HOURS_PER_WEEK = ((CLOSE_SLOT - OPEN_SLOT) / 2) * 5; // 32.5
const HOURS_PER_WEEK = 7 * 24; // 168
const NYSE_SHARE = Math.round((NYSE_HOURS_PER_WEEK / HOURS_PER_WEEK) * 100); // 19

/** One week as seven bars. `always` fills every hour; otherwise only NYSE hours are lit. */
function WeekGrid({ label, always }: { label: string; always: boolean }) {
  return (
    <div role="img" aria-label={label} className="space-y-1.5">
      {DAYS.map((day, d) => {
        const openToday = always || d < 5;
        const from = always ? 0 : OPEN_SLOT / SLOTS;
        const to = always ? 1 : CLOSE_SLOT / SLOTS;
        return (
          <div key={day} className="flex items-center gap-3">
            <span className="label-mono w-8 shrink-0 text-[10px]">{day}</span>
            <div className="week-track">
              {openToday && (
                <Reveal
                  as="span"
                  kind="line"
                  index={d}
                  className={`week-fill ${always ? "bg-lime" : "bg-mute"}`}
                  style={
                    {
                      left: `${from * 100}%`,
                      width: `${(to - from) * 100}%`,
                    } as CSSProperties
                  }
                />
              )}
              <span className="week-ticks" />
            </div>
          </div>
        );
      })}
      <div className="flex items-center gap-3" aria-hidden="true">
        <span className="w-8 shrink-0" />
        <div className="label-mono flex flex-1 justify-between text-[10px] text-faint">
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
    <section aria-labelledby="always-open-title" className="mt-24 sm:mt-32">
      <SectionHeading
        id="always-open-title"
        eyebrow="Any hour, any day"
        title="Open when Wall Street isn't"
        italic="Wall Street isn't"
      >
        The New York Stock Exchange is open {NYSE_HOURS_PER_WEEK} of the{" "}
        {HOURS_PER_WEEK} hours in a week, about {NYSE_SHARE}%. Stock tokens on
        Solana can be traded during all of them.
      </SectionHeading>

      <div className="mt-12 grid gap-x-16 gap-y-12 lg:grid-cols-2">
        <div>
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <h3 className="label-mono">New York Stock Exchange</h3>
              <p className="mt-2 font-display text-6xl font-light leading-none text-mute sm:text-7xl">
                <CountUp value={NYSE_HOURS_PER_WEEK} decimals={1} mono={false} />
                <span className="ml-2 font-sans text-base font-medium text-mute">
                  hrs a week
                </span>
              </p>
            </div>
            <span className="num pb-1 text-sm text-mute">
              <CountUp value={NYSE_SHARE} suffix="%" />
            </span>
          </div>
          <WeekGrid
            always={false}
            label={`Weekly calendar: the New York Stock Exchange is open ${NYSE_HOURS_PER_WEEK} of ${HOURS_PER_WEEK} hours, on weekdays from 9:30am to 4:00pm New York time`}
          />
        </div>

        <div>
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <h3 className="label-mono">Stock tokens on Solana</h3>
              <p className="mt-2 font-display text-6xl font-light leading-none text-lime sm:text-7xl">
                <CountUp value={HOURS_PER_WEEK} mono={false} />
                <span className="ml-2 font-sans text-base font-medium text-mute">
                  hrs a week
                </span>
              </p>
            </div>
            <span className="num pb-1 text-sm text-lime">
              <CountUp value={100} suffix="%" />
            </span>
          </div>
          <WeekGrid
            always
            label={`Weekly calendar: stock tokens on Solana can be traded all ${HOURS_PER_WEEK} hours of the week`}
          />
        </div>
      </div>

      <Reveal as="p" className="mt-8 max-w-prose text-xs leading-relaxed text-mute">
        Regular hours are 9:30am to 4:00pm New York time, Monday to Friday
        (holidays not shown). While the stock market is closed a
        token&apos;s price can drift, which is why each card shows how it
        compares with CoinGecko&apos;s reference price.
      </Reveal>
    </section>
  );
}
