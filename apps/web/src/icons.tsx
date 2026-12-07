/* Line icons drawn for CreditPay (24 x 24, stroke currentColor). */

const PATHS = {
  back: <path d="M15 5l-7 7 7 7" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="3" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  share: (
    <>
      <path d="M12 15V4M8 8l4-4 4 4" />
      <path d="M8 11H6a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7a1 1 0 0 0-1-1h-2" />
    </>
  ),
  sms: (
    <>
      <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4a2 2 0 0 1-2-2Z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0Z" />
      <path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  bell: (
    <>
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.3" />
    </>
  ),
  chevron: <path d="m9 6 6 6-6 6" />,
  fingerprint: (
    <>
      <path d="M6.5 6.2A8 8 0 0 1 20 12v1" />
      <path d="M4 12a8 8 0 0 1 1-3.9" />
      <path d="M8 12a4 4 0 0 1 8 0c0 3.2-.6 5.7-1.8 8" />
      <path d="M12 12c0 3.6-.8 6.4-2.4 8.6" />
      <path d="M4.5 16.5c.9-1.2 1.4-2.7 1.5-4.5" />
      <path d="M19.4 17c-.3 1.2-.7 2.3-1.2 3.3" />
    </>
  ),
  crown: <path d="M4 17 3 8l5 4 4-6 4 6 5-4-1 9Z" />,
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" />
      <path d="M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16" />
      <path d="M20 20v-4h-4" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={`icon ${className}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

export function WhatsAppIcon({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"
      />
    </svg>
  );
}

/** The mark's orange fan, broadcasting: CreditPay's own take on "invite". Waves pulse outward. */
export function BroadcastArt() {
  return (
    <svg className="broadcast-art" viewBox="0 0 120 90" aria-hidden="true">
      <g className="broadcast-fan">
        <path d="M39.2 36.7A11.0 11.0 0 1 0 39.2 53.3L56.0 72.7A36.6 36.6 0 0 0 56.0 17.3Z" fill="#fff" />
      </g>
      <path className="broadcast-wave w1" d="M70 32a18 18 0 0 1 0 26" />
      <path className="broadcast-wave w2" d="M80 24a30 30 0 0 1 0 42" />
      <path className="broadcast-wave w3" d="M90 16a42 42 0 0 1 0 58" />
    </svg>
  );
}

const LAUREL_LEAVES = [[-30.6,83.4,-181.3,0],[-25.4,76.5,-105.3,0],[-38.6,74.1,-168.1,1],[-32.0,68.6,-92.1,1],[-44.1,63.3,-154.4,2],[-36.4,59.5,-78.4,2],[-47.2,51.3,-141.7,3],[-38.8,49.2,-65.7,3],[-48.0,38.0,-130.9,4],[-39.4,37.6,-54.9,4],[-46.7,23.6,-122.2,5],[-38.2,24.4,-46.2,5]] as const;

/** A laurel wreath round a star, for the leaderboard header. Leaves grow up each branch. */
export function LaurelArt() {
  return (
    <svg className="laurel-art" viewBox="0 0 120 100" aria-hidden="true">
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(60 0) scale(${side} 1)`}>
          <path d="M-16 88Q-50 70 -42 22" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
          {LAUREL_LEAVES.map(([x, y, angle, step], index) => (
            <ellipse
              key={index}
              className="laurel-leaf"
              style={{ animationDelay: `${0.1 + step * 0.07}s` }}
              cx={x}
              cy={y}
              rx="7"
              ry="3.4"
              transform={`rotate(${angle} ${x} ${y})`}
              fill="#fff"
            />
          ))}
        </g>
      ))}
      <path
        className="laurel-star"
        d="M60 26l7.6 15.4 17 2.5-12.3 12 2.9 16.9L60 64.8l-15.2 8 2.9-16.9-12.3-12 17-2.5Z"
        fill="#fff"
      />
    </svg>
  );
}

/** Medals for the top three, each with ribbon tails. Original artwork. */
export function Medal({ place }: { place: 1 | 2 | 3 }) {
  const fills = { 1: ["#ffd65a", "#f2a900"], 2: ["#eef1f5", "#a9b2bd"], 3: ["#f6b37c", "#c26a2c"] }[place];
  const ribbons = { 1: "#d96f00", 2: "#4f6b8a", 3: "#7c4a03" }[place];
  const id = `medal-${place}`;
  return (
    <svg className={`medal medal-${place}`} viewBox="0 0 40 48" width="34" height="41" aria-label={`Place ${place}`} role="img">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={fills[0]} />
          <stop offset="1" stopColor={fills[1]} />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx="20" cy="17" r="14" />
        </clipPath>
      </defs>
      <path d="M12 26 8 46l7-4 4 5 3-19Z" fill={ribbons} />
      <path d="M28 26l4 20-7-4-4 5-3-19Z" fill={ribbons} opacity="0.85" />
      <circle cx="20" cy="17" r="14" fill={`url(#${id})`} />
      <circle cx="20" cy="17" r="10.5" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.5" />
      <g clipPath={`url(#${id}-clip)`}>
        <rect className="medal-shine" x="6" y="0" width="7" height="34" fill="#fff" opacity="0.45" />
      </g>
      <text x="20" y="21.5" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff" fontFamily="inherit">
        {place}
      </text>
    </svg>
  );
}
