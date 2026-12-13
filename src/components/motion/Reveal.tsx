import type { CSSProperties, ElementType, ReactNode } from "react";

/**
 * Scroll-reveal building blocks. They only render markup and data attributes; the
 * observing is done once for the whole page by MotionRoot and the motion itself is CSS
 * (globals.css, "Scroll reveals"). Without JS or with reduced motion, all of it is
 * simply visible.
 */

function stagger(index: number | undefined, style?: CSSProperties): CSSProperties | undefined {
  if (index == null) return style;
  return { ...style, "--i": index } as CSSProperties;
}

interface RevealProps {
  children?: ReactNode;
  as?: ElementType;
  /** rise: up 16px + fade. line: a rule or bar drawing from the left. fade: fade only. */
  kind?: "rise" | "line" | "fade";
  /** Position in a staggered group: each step waits a little longer. */
  index?: number;
  className?: string;
  style?: CSSProperties;
  [key: string]: unknown;
}

export function Reveal({
  children,
  as: Tag = "div",
  kind = "rise",
  index,
  className,
  style,
  ...rest
}: RevealProps) {
  return (
    <Tag data-reveal={kind} className={className} style={stagger(index, style)} {...rest}>
      {children}
    </Tag>
  );
}

/**
 * A headline whose words rise out of a line mask one after another. `italic` marks a
 * phrase inside `text` to set in the italic accent style.
 */
export function Words({
  text,
  italic,
  italicClassName = "accent-italic",
  startIndex = 0,
  immediate = false,
}: {
  /** Play on page load with CSS alone instead of waiting to be scrolled into view. */
  immediate?: boolean;
  text: string;
  italic?: string;
  italicClassName?: string;
  startIndex?: number;
}) {
  const at = italic ? text.indexOf(italic) : -1;
  const parts: { text: string; italic: boolean }[] =
    at >= 0 && italic
      ? [
          { text: text.slice(0, at), italic: false },
          { text: italic, italic: true },
          { text: text.slice(at + italic.length), italic: false },
        ]
      : [{ text, italic: false }];

  let i = startIndex;
  return (
    <span data-reveal={immediate ? undefined : "words"} className={immediate ? "words words-now" : "words"}>
      {parts.flatMap((part, p) =>
        part.text
          .split(/\s+/)
          .filter(Boolean)
          .map((word, w) => (
            <span key={`${p}-${w}`}>
              <span className="word">
                <span
                  className={`word-inner ${part.italic ? italicClassName : ""}`}
                  style={{ "--i": i++ } as CSSProperties}
                >
                  {word}
                </span>
              </span>{" "}
            </span>
          ))
      )}
    </span>
  );
}

/** Small mono section label that types in, followed by a hairline that draws. */
export function Label({
  children,
  as: Tag = "p",
  className = "",
  rule = true,
  dot,
  immediate = false,
  id,
}: {
  id?: string;
  /** Play on page load with CSS alone instead of waiting to be scrolled into view. */
  immediate?: boolean;
  children: string;
  as?: ElementType;
  className?: string;
  /** Draw the hairline after the text. */
  rule?: boolean;
  /** Optional status dot before the text. */
  dot?: "lime" | "warn" | "dust";
}) {
  const dotColor =
    dot === "lime" ? "bg-lime" : dot === "warn" ? "bg-warn" : dot === "dust" ? "bg-dust" : "";
  return (
    <Tag
      id={id}
      data-reveal={immediate ? undefined : "label"}
      className={`typed-label label-mono ${immediate ? "typed-label-now" : ""} ${className}`}
    >
      {dot && (
        <span aria-hidden="true" className={`typed-label-dot ${dotColor}`} />
      )}
      <span
        className="typed-label-text"
        style={{ "--chars": children.length } as CSSProperties}
      >
        {children}
      </span>
      {rule && <span aria-hidden="true" className="typed-label-rule" />}
    </Tag>
  );
}
