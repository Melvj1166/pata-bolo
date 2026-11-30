/**
 * Home hero illustration: caller GPS in one place, the patient somewhere else,
 * and spoken landmarks shrinking the search circle until the call-taker confirms.
 * Pure SVG + CSS (see `.pv-*` in index.css). Static final frame under reduced motion.
 */
export default function PatientVisual() {
  return (
    <figure
      className="pv relative overflow-hidden rounded-2xl border border-line/80 bg-panel shadow-2xl shadow-black/40"
      aria-label="Illustration: the caller's GPS shows Hyderabad, while spoken landmarks narrow the patient's location to one gate in a Bihar village."
    >
      {/* Spoken landmarks */}
      <div className="flex items-start gap-3 border-b border-line/70 px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
          <MicGlyph className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Caller says</p>
          <p className="mt-1 text-[17px] leading-snug text-ink">
            &ldquo;<span className="pv-word pv-s1">behind the Hanuman mandir</span>,{" "}
            <span className="pv-word pv-s2">past the rice mill</span>, <span className="pv-word pv-s3">blue gate</span>
            &rdquo;
          </p>
        </div>
      </div>

      <svg viewBox="0 0 520 340" className="block h-auto w-full" role="presentation" aria-hidden="true">
        <defs>
          <pattern id="pv-grid" width="26" height="26" patternUnits="userSpaceOnUse">
            <path d="M26 0H0V26" fill="none" stroke="#1E2A44" strokeWidth="0.75" opacity="0.55" />
          </pattern>
        </defs>
        <rect width="520" height="340" fill="url(#pv-grid)" />

        {/* Village: fields, a road, a canal */}
        <path d="M-10 250 C 120 230, 210 268, 330 212 S 470 150, 540 168" fill="none" stroke="#1E2A44" strokeWidth="14" strokeLinecap="round" />
        <path d="M250 -10 C 262 90, 300 160, 312 230 S 330 320, 336 360" fill="none" stroke="#1E2A44" strokeWidth="9" strokeLinecap="round" />
        <path d="M150 360 C 190 300, 170 260, 240 230" fill="none" stroke="#1d3a66" strokeWidth="3" opacity="0.6" strokeLinecap="round" />

        {/* Caller GPS inset: a different city entirely */}
        <g>
          <rect x="16" y="16" width="176" height="74" rx="10" fill="#0B1220" stroke="#3a1c24" />
          <circle className="pv-ping" cx="42" cy="53" r="9" fill="none" stroke="#EF4444" strokeWidth="2" />
          <circle cx="42" cy="53" r="6.5" fill="#EF4444" stroke="#0B1220" strokeWidth="2" />
          <text x="64" y="47" fill="#EF4444" fontSize="11" fontWeight="600" letterSpacing="1.2">CALLER GPS</text>
          <text x="64" y="65" fill="#E6EDF7" fontSize="14" fontWeight="600">Hyderabad</text>
          <text x="64" y="80" fill="#8FA0BF" fontSize="11">where the phone is</text>
        </g>

        <g className="pv-scene">
          {/* Search circle, shrinking with every landmark */}
          <circle className="pv-ring" cx="336" cy="198" r="150" fill="#3B82F6" fillOpacity="0.07" stroke="#3B82F6" strokeOpacity="0.7" strokeWidth="1.5" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />

          {/* Landmark 1: Hanuman mandir */}
          <g className="pv-in pv-s1">
            <path d="M236 126 l9 -14 l9 14 z" fill="#F59E0B" />
            <rect x="237" y="126" width="16" height="9" fill="#F59E0B" opacity="0.75" />
            <text x="262" y="134" fill="#E6EDF7" fontSize="12">Hanuman mandir</text>
          </g>
          {/* Landmark 2: rice mill */}
          <g className="pv-in pv-s2">
            <rect x="428" y="150" width="20" height="15" rx="2" fill="#8FA0BF" />
            <rect x="442" y="139" width="6" height="11" fill="#8FA0BF" />
            <text x="438" y="182" fill="#E6EDF7" fontSize="12" textAnchor="middle">rice mill</text>
          </g>
          {/* Landmark 3: blue gate, where the pin lands */}
          <g className="pv-in pv-s3">
            <rect x="320" y="204" width="32" height="4" rx="1" fill="#3B82F6" />
            <rect x="322" y="208" width="3" height="13" fill="#3B82F6" />
            <rect x="347" y="208" width="3" height="13" fill="#3B82F6" />
            <text x="360" y="219" fill="#E6EDF7" fontSize="12">blue gate</text>
          </g>
          <g className="pv-pin">
            <path d="M336 200 c-11 -13 -17 -22 -17 -30 a17 17 0 1 1 34 0 c0 8 -6 17 -17 30 z" fill="#3B82F6" stroke="#E6EDF7" strokeWidth="2.5" />
            <circle cx="336" cy="170" r="5.5" fill="#E6EDF7" />
          </g>

          {/* Human confirmation */}
          <g className="pv-confirm">
            <rect x="248" y="250" width="176" height="30" rx="15" fill="#0f2a1b" stroke="#22C55E" strokeOpacity="0.7" />
            <text x="336" y="270" fill="#22C55E" fontSize="13" fontWeight="600" textAnchor="middle">
              ✓ Confirmed by call-taker
            </text>
          </g>
        </g>

        <text x="24" y="322" fill="#8FA0BF" fontSize="11" letterSpacing="1.2">PATIENT · VILLAGE IN BIHAR</text>
      </svg>
    </figure>
  );
}

export function MicGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}
