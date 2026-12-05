import type { CSSProperties } from "react";

/*
 * The CreditPay mark as vectors, measured from the designer's mark.png: a black C ring with an
 * orange fan in its opening. 141 x 140 units.
 */
const RING = "M101.88 7.99A69.5 69.5 0 1 0 101.88 132.01L83.58 110.96A43 43 0 1 1 83.58 29.04Z";
const FAN = "M83.95 54.53A20.5 20.5 0 1 0 83.95 85.47L115.44 121.7A68.5 68.5 0 0 0 115.44 18.3Z";

interface MarkProps {
  size?: number;
  /**
   * draw: the outline draws itself in orange, fills, settles.
   * loop: draws, then a highlight keeps sweeping around the ring (loading screens).
   * still: no motion.
   */
  motion?: "draw" | "loop" | "still";
  /** light: all white, for dark backgrounds. brand: for orange backgrounds, the fan turns white. */
  tone?: "ink" | "light" | "brand";
  className?: string;
}

export function LogoMark({ size = 40, motion = "still", tone = "ink", className = "" }: MarkProps) {
  return (
    <svg
      className={`logo-mark is-${motion} is-${tone} ${className}`}
      viewBox="0 0 141 140"
      width={size}
      height={(size * 140) / 141}
      aria-hidden="true"
    >
      <path className="logo-ring" d={RING} />
      <path className="logo-fan" d={FAN} />
      {motion !== "still" && (
        <>
          <path className="logo-trace logo-trace-ring" d={RING} pathLength={1} />
          <path className="logo-trace logo-trace-fan" d={FAN} pathLength={1} />
        </>
      )}
      {motion === "loop" && <path className="logo-sweep" d={RING} pathLength={1} />}
    </svg>
  );
}

/** Mark plus the CreditPay name, laid out like the designer's wordmark. */
export function Logo({
  height = 28,
  motion = "still",
  tone = "ink",
  className = "",
}: {
  height?: number;
  motion?: MarkProps["motion"];
  tone?: MarkProps["tone"];
  className?: string;
}) {
  return (
    <span
      className={`logo is-${motion} is-${tone} ${className}`}
      style={{ "--logo-h": `${height}px` } as CSSProperties}
      role="img"
      aria-label="CreditPay"
    >
      <LogoMark size={(height * 141) / 140} motion={motion} tone={tone} />
      <img className="logo-word" src="/wordmark-text.png" alt="" draggable={false} />
    </span>
  );
}

/** Full-screen loading state: the mark draws on, then keeps a sweep going until content arrives. */
export function LogoLoader({ label = "Loading", tone = "ink" }: { label?: string; tone?: MarkProps["tone"] }) {
  return (
    <div className={`logo-loader is-${tone}`} role="status" aria-live="polite">
      <Logo height={56} motion="loop" tone={tone} />
      <span className="sr-only">{label}</span>
    </div>
  );
}
