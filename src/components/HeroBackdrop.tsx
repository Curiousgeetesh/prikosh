/**
 * The ambient backdrop behind the desk hero: a faint chart grid with two
 * NAV-like journeys that draw themselves in on load, then breathe gently.
 * It says what PriKosh is - markets, watched calmly - before a word is read.
 * Pure SVG + CSS; fully static under prefers-reduced-motion.
 */
export function HeroBackdrop() {
  return (
    <div className="hero-backdrop" aria-hidden="true">
      <svg viewBox="0 0 1200 460" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="bg-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--indigo)" stopOpacity="0.10" />
            <stop offset="100%" stopColor="var(--indigo)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* chart grid */}
        {[80, 160, 240, 320, 400].map((y) => (
          <line key={y} x1="0" x2="1200" y1={y} y2={y} className="bg-grid" />
        ))}
        {[150, 350, 550, 750, 950, 1150].map((x) => (
          <line key={x} x1={x} x2={x} y1="0" y2="460" className="bg-grid" />
        ))}

        <g className="bg-drift">
          {/* the long steady journey */}
          <path
            className="bg-line bg-line-indigo"
            d="M-20 420 L90 392 L180 400 L290 350 L380 362 L470 318 L560 330 L650 272 L760 288 L850 236 L940 250 L1050 178 L1130 190 L1220 130"
          />
          <path
            className="bg-area"
            d="M-20 420 L90 392 L180 400 L290 350 L380 362 L470 318 L560 330 L650 272 L760 288 L850 236 L940 250 L1050 178 L1130 190 L1220 130 L1220 460 L-20 460 Z"
            fill="url(#bg-fill)"
          />
          {/* the bumpier ride that still gets there */}
          <path
            className="bg-line bg-line-marigold"
            d="M-20 300 L80 330 L170 262 L280 322 L370 240 L480 296 L570 208 L680 260 L770 186 L880 232 L970 150 L1080 196 L1220 96"
          />
          <circle className="bg-dot bg-dot-indigo" cx="1220" cy="130" r="5" />
          <circle className="bg-dot bg-dot-marigold" cx="1220" cy="96" r="5" />
        </g>
      </svg>
    </div>
  );
}
