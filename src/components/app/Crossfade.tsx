"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Visual only: when `id` changes, the previous content fades out on top of the new content
 * fading in, instead of one replacing the other in a single frame. The outgoing copy is
 * inert and hidden from assistive tech, and is removed after the fade.
 */
export function Crossfade({
  id,
  children,
  as: Tag = "div",
  className = "",
}: {
  id: string;
  children: ReactNode;
  as?: "div" | "span";
  className?: string;
}) {
  const last = useRef<{ id: string; node: ReactNode }>({ id, node: children });
  const [leaving, setLeaving] = useState<{ id: string; node: ReactNode } | null>(null);
  const [entered, setEntered] = useState(false);

  useIsoLayoutEffect(() => {
    if (last.current.id === id) return;
    setLeaving(last.current);
    setEntered(true);
    const timer = setTimeout(() => setLeaving(null), 220);
    return () => clearTimeout(timer);
  }, [id]);

  // Runs after the effect above, so `last` still holds the old content when the id changes.
  useIsoLayoutEffect(() => {
    last.current = { id, node: children };
  });

  const cell = "col-start-1 row-start-1 min-w-0";
  return (
    <Tag className={`grid ${className}`}>
      {leaving && leaving.id !== id && (
        <Tag key={leaving.id} aria-hidden="true" inert className={`${cell} ds-fade-out`}>
          {leaving.node}
        </Tag>
      )}
      <Tag key={id} className={`${cell} ${entered ? "ds-fade-in" : ""}`}>
        {children}
      </Tag>
    </Tag>
  );
}
