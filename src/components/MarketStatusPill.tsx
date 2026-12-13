import type { MarketHoursStatus } from "@/lib/types";

/** Green while Wall Street is open, amber while it is closed (tokens still trade either way). */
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
      className={`max-w-full items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
        open
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-amber-200 bg-amber-50 text-amber-900"
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${
          open ? "bg-emerald-500" : "bg-amber-500"
        } animate-pulse`}
      />
      <span className="truncate">{status.label}</span>
    </span>
  );
}
