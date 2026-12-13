interface CtaButtonsProps {
  connected: boolean;
  onDemo: () => void;
  onConnect: () => void;
  className?: string;
}

/** The two landing-page calls to action, used in the hero and again at the bottom. */
export function CtaButtons({
  connected,
  onDemo,
  onConnect,
  className = "",
}: CtaButtonsProps) {
  return (
    <div className={`flex flex-col gap-3 sm:flex-row ${className}`}>
      <button type="button" onClick={onDemo} className="btn-primary">
        Try it with a demo wallet
      </button>
      <button type="button" onClick={onConnect} className="btn-ghost">
        {connected ? "See your coins" : "Connect wallet"}
      </button>
    </div>
  );
}
