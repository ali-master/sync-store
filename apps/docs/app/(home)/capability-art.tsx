const drawings = {
  sync: (
    <g>
      {[-67, 67].map((x) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <rect x="-28" y="-22" width="56" height="44" rx="6" fill="var(--tile)" />
          <path d="M-28-10H28M-21-16h.5m5 0h.5M-18 1H7M-18 10H-4" />
          <circle cx="23" cy="17" r="8" fill="currentColor" stroke="var(--tile)" />
        </g>
      ))}
      <path d="M-22-7h44l-6-6M22 7h-44l6 6" strokeWidth="2.5" />
    </g>
  ),
  storage: (
    <g>
      <path d="M-110 0h220" strokeDasharray="3 5" />
      {[-22, -3, 16].map((y) => (
        <g key={y} transform={`translate(0 ${y})`}>
          <path d="M-37 0v11a37 10 0 0 0 74 0V0" fill="var(--wash)" />
          <ellipse rx="37" ry="10" fill="var(--tile)" />
          <path d="M14 14l10-2" />
        </g>
      ))}
      <path d="M-82-9l-10 9 10 9m-6-9h19M82-9l10 9-10 9m6-9H69" />
    </g>
  ),
  version: (
    <g>
      <path d="M-112 14h224M-68 14c32 0 20-34 51-34h32c31 0 19 34 52 34" />
      {[-68, 0, 68].map((x) => (
        <circle key={x} cx={x} cy="14" r="7" fill="var(--tile)" />
      ))}
      <circle cy="-20" r="12" fill="currentColor" stroke="var(--wash)" strokeWidth="6" />
    </g>
  ),
  collab: (
    <g>
      <rect x="-36" y="-30" width="72" height="60" rx="6" fill="var(--tile)" />
      <path d="M-24-15H21M-24-2H8M-24 11H-4M-24 13v-4" />
      <path d="M-77-22l13 32 5-14 15-5zM21 5l13 32 5-14 15-5z" fill="currentColor" />
    </g>
  ),
  jobs: (
    <g>
      <path d="M-77 0h52q10 0 10-10v-4q0-10 10-10h18M-25 0q10 0 10 10v4q0 10 10 10h18M34-24h16q10 0 10 10v4q0 10 10 10h15" />
      <circle cx="-77" r="11" fill="currentColor" />
      <rect x="12" y="-35" width="22" height="22" rx="5" fill="var(--tile)" />
      <rect x="12" y="13" width="22" height="22" rx="5" fill="var(--tile)" />
      <circle cx="85" r="11" fill="var(--wash)" />
    </g>
  ),
  ai: (
    <g>
      <path d="M0-32Q3-3 32 0 3 3 0 32-3 3-32 0-3-3 0-32Z" fill="var(--wash)" />
      <path d="M-72-26h-8v52h8M72-26h8v52h-8M40-27v16m-8-8h16M-40 12v16m-8-8h16" />
    </g>
  ),
  access: (
    <g>
      <circle cx="-20" r="27" fill="var(--wash)" />
      <circle cx="-27" r="8" fill="var(--tile)" />
      <path d="M7 6h20v10h12V6h15V-6H7" fill="var(--wash)" />
    </g>
  ),
  protection: (
    <g>
      <path d="M-92-15H92M-92 0H92M-92 15H92" strokeDasharray="2 6" />
      <path d="M0-34l30 11C30 10 23 22 0 34-23 22-30 10-30-23Z" fill="var(--tile)" />
      <path d="M-12-1l8 9L14-10" strokeWidth="3" />
    </g>
  ),
  insights: (
    <g>
      <path d="M-82 24H82M-82 0H82M-82-24H82" strokeDasharray="3 5" />
      <path d="M-82 17l35-27L-8 9l42-35L82 0" strokeWidth="2.5" />
      <circle cx="-8" cy="9" r="6" fill="var(--tile)" />
      <circle cx="34" cy="-26" r="6" fill="currentColor" />
    </g>
  ),
  scale: (
    <g>
      <circle r="33" fill="var(--tile)" />
      <ellipse rx="15" ry="33" />
      <path d="M-33 0H33M-28-17H28M-28 17H28M-90 0H-48M48 0H90" />
      <circle cx="-75" r="5" fill="currentColor" />
      <circle cx="75" r="5" fill="currentColor" />
    </g>
  ),
  tools: (
    <g>
      <rect x="-47" y="-31" width="94" height="62" rx="7" fill="var(--tile)" />
      <path d="M-47-15h94M-38-23h1m6 0h1M-29-4l13 10-13 10M-4 16h21" strokeWidth="2.5" />
    </g>
  ),
  hosting: (
    <g>
      {[-17, 17].map((y) => (
        <g key={y} transform={`translate(0 ${y})`}>
          <rect x="-51" y="-13" width="102" height="26" rx="6" fill="var(--tile)" />
          <circle cx="-37" r="3" fill="currentColor" />
          <path d="M18 0h19" />
        </g>
      ))}
    </g>
  ),
};

export function CapabilityArt({ name }: { name: keyof typeof drawings }) {
  return (
    <svg
      className="capability-art"
      viewBox="-130 -54 260 108"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {drawings[name]}
    </svg>
  );
}
