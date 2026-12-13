/**
 * The one IntersectionObserver the whole page shares. `onceVisible` calls back the
 * first time an element scrolls into view, then forgets it.
 */
type Callback = () => void;

let observer: IntersectionObserver | null = null;
const callbacks = new WeakMap<Element, Callback>();

function getObserver(): IntersectionObserver | null {
  if (observer) return observer;
  if (typeof window === "undefined" || !("IntersectionObserver" in window)) return null;
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const cb = callbacks.get(entry.target);
        callbacks.delete(entry.target);
        observer?.unobserve(entry.target);
        cb?.();
      }
    },
    // Fire a little after the element's top edge has entered the viewport.
    { rootMargin: "0px 0px -8% 0px", threshold: 0.01 }
  );
  return observer;
}

/** Returns a function that cancels the watch. */
export function onceVisible(el: Element, cb: Callback): () => void {
  const io = getObserver();
  if (!io) {
    cb();
    return () => {};
  }
  callbacks.set(el, cb);
  io.observe(el);
  return () => {
    callbacks.delete(el);
    io.unobserve(el);
  };
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
