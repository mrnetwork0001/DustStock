/**
 * The DustStock mark: three rising bars. The first is loose dust, the second is half
 * dust and half solid, the third is solid. Same geometry as public/icon.svg, without
 * the tile behind it. The dots drift a little when a parent `.logo-hover` is hovered.
 */
export function LogoMark({
  size = 28,
  className = "",
  title,
}: {
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="72 80 376 352"
      width={(size * 376) / 352}
      height={size}
      className={`logo-mark ${className}`}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <g fill="var(--color-dust)">
        <circle className="logo-dot" cx="106" cy="394" r="17" />
        <circle className="logo-dot" cx="151" cy="396" r="17" />
        <circle className="logo-dot" cx="103" cy="349" r="17" />
        <circle className="logo-dot" cx="150" cy="351" r="17" />
        <circle className="logo-dot" cx="109" cy="305" r="16" />
        <circle className="logo-dot" cx="153" cy="301" r="14" />
        <circle className="logo-dot logo-dot-loose" cx="118" cy="256" r="11" opacity="0.75" />
        <circle className="logo-dot logo-dot-loose" cx="157" cy="238" r="8" opacity="0.5" />
        <circle className="logo-dot" cx="234" cy="268" r="17" />
        <circle className="logo-dot" cx="279" cy="266" r="17" />
        <circle className="logo-dot" cx="232" cy="223" r="16" />
        <circle className="logo-dot" cx="280" cy="220" r="15" />
        <circle className="logo-dot logo-dot-loose" cx="246" cy="178" r="11" opacity="0.75" />
      </g>
      <rect x="208" y="296" width="96" height="120" rx="20" fill="var(--color-lime)" />
      <rect x="336" y="96" width="96" height="320" rx="20" fill="var(--color-lime)" />
    </svg>
  );
}

/** Mark + wordmark, as used in the header and footer. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display text-[1.35rem] leading-none tracking-tight text-bone ${className}`}>
      <span className="italic">Dust</span>
      <span className="font-medium">Stock</span>
    </span>
  );
}
