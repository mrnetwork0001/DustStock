import type { ReactNode } from "react";

export function SectionHeading({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="max-w-2xl">
      {eyebrow && (
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
          {eyebrow}
        </p>
      )}
      <h2
        id={id}
        className="mt-1 text-2xl font-bold tracking-tight text-zinc-950"
      >
        {title}
      </h2>
      {children && (
        <p className="mt-2 text-sm leading-relaxed text-zinc-600">{children}</p>
      )}
    </div>
  );
}
