import type { ReactNode } from "react";
import { Label, Reveal, Words } from "../motion/Reveal";

/**
 * Section opener: a small mono label that types in and draws a hairline, then a
 * Fraunces headline whose words rise into place. `italic` names the phrase inside
 * `title` to set in the italic accent.
 */
export function SectionHeading({
  id,
  eyebrow,
  title,
  italic,
  children,
  className = "",
}: {
  id: string;
  eyebrow?: string;
  title: string;
  italic?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {eyebrow && <Label>{eyebrow}</Label>}
      <h2
        id={id}
        className="mt-5 max-w-3xl font-display text-4xl font-normal leading-[1.05] tracking-[-0.02em] text-bone sm:text-5xl"
      >
        <Words text={title} italic={italic} />
      </h2>
      {children && (
        <Reveal as="p" className="mt-4 max-w-xl text-base leading-relaxed text-mute">
          {children}
        </Reveal>
      )}
    </div>
  );
}
