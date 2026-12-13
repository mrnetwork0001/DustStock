import type { MarketHoursStatus } from "@/lib/types";

/**
 * One-line market status: a lime dot while Wall Street is open, amber while it is
 * closed (tokens still trade either way). A mono status line, not a badge.
 */
export function MarketStatusPill({
  status,
  className = "inline-flex",
}: {
  status: MarketHoursStatus;
  className?: string;
}) {
  const open = status.wallStreetOpen;
  return (
    <span
      role="status"
      title={status.sublabel}
      className={`label-mono max-w-full items-center gap-2 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`status-dot h-1.5 w-1.5 shrink-0 rounded-full ${open ? "bg-lime" : "bg-warn"}`}
      />
      <span className="truncate">{status.label}</span>
    </span>
  );
}
