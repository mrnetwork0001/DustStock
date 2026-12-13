import { ArrowRight, Wallet } from "lucide-react";

interface CtaButtonsProps {
  connected: boolean;
  onDemo: () => void;
  onConnect: () => void;
  className?: string;
  /** "dark" for use on a dark band */
  tone?: "light" | "dark";
}

/** The two landing-page calls to action, used in the hero and again at the bottom. */
export function CtaButtons({
  connected,
  onDemo,
  onConnect,
  className = "",
  tone = "light",
}: CtaButtonsProps) {
  return (
    <div className={`flex flex-col gap-3 sm:flex-row ${className}`}>
      <button
        type="button"
        onClick={onDemo}
        className={`inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold shadow-sm transition ${
          tone === "dark"
            ? "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
            : "bg-emerald-600 text-white hover:bg-emerald-700"
        }`}
      >
        Try it with a demo wallet
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onConnect}
        className={`inline-flex items-center justify-center gap-2 rounded-full border px-6 py-3 text-sm font-bold transition ${
          tone === "dark"
            ? "border-zinc-600 bg-transparent text-white hover:bg-zinc-800"
            : "border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-100"
        }`}
      >
        <Wallet className="h-4 w-4" aria-hidden="true" />
        {connected ? "See your coins" : "Connect wallet"}
      </button>
    </div>
  );
}
