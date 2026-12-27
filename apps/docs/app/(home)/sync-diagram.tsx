const endpoints = [
  {
    x: 82,
    y: 120,
    slug: "tabs",
    label: "Browser tabs",
    icon: "M-16-12h32v24h-32zM-16-5h32m-27-3.5h.2m4 0h.2",
  },
  {
    x: 598,
    y: 120,
    slug: "frameworks",
    label: "Frameworks",
    icon: "M-6-16H6q4 0 4 4v24q0 4-4 4H-6q-4 0-4-4v-24q0-4 4-4Zm3 28h6M-2-12h4",
  },
  { x: 82, y: 391, slug: "cli", label: "CLI", icon: "M-15-9l10 9-10 9M1 9h13" },
  {
    x: 598,
    y: 391,
    slug: "server-storage",
    label: "Server storage",
    icon: "M-14-10a14 5 0 1 0 28 0 14 5 0 1 0-28 0v20a14 5 0 0 0 28 0v-20M-14 0a14 5 0 0 0 28 0",
  },
];

export function SyncDiagram() {
  return (
    <svg
      className="sync-diagram"
      viewBox="0 0 680 520"
      fill="none"
      role="group"
      aria-label="Explore client and server guides"
    >
      <defs>
        <linearGradient id="top" x1="0" x2=".8" y1="0" y2="1">
          <stop stopColor="#69b7ff" />
          <stop offset=".34" stopColor="#3286ff" />
          <stop offset=".73" stopColor="#0963ff" />
          <stop offset="1" stopColor="#0042f5" />
        </linearGradient>
        <linearGradient id="casing">
          <stop stopColor="#1352e7" />
          <stop offset=".04" stopColor="#237eff" />
          <stop offset=".44" stopColor="#0651f9" />
          <stop offset=".5" stopColor="#0045e6" />
          <stop offset=".56" stopColor="#002dbe" />
          <stop offset=".96" stopColor="#0044df" />
          <stop offset="1" stopColor="#297dff" />
        </linearGradient>
        <linearGradient id="metal">
          <stop stopColor="#bdcdee" />
          <stop offset=".05" stopColor="#f1f7ff" />
          <stop offset=".45" stopColor="#d1e1ff" />
          <stop offset=".5" stopColor="#bdcdf2" />
          <stop offset=".56" stopColor="#99b1e6" />
          <stop offset=".96" stopColor="#ccdcff" />
          <stop offset="1" stopColor="#edf5ff" />
        </linearGradient>
        <linearGradient id="glass" x2=".6" y2="1">
          <stop stopColor="#effaff" />
          <stop offset=".6" stopColor="#459aff" stopOpacity=".65" />
          <stop offset="1" stopColor="#c0ebff" stopOpacity=".84" />
        </linearGradient>
        <linearGradient id="beam" x2="0" y2="1">
          <stop stopColor="#036bff" stopOpacity=".55" />
          <stop offset="1" stopColor="#6cdfff" stopOpacity=".1" />
        </linearGradient>
        <filter id="soft-shadow" x="-.5" y="-.6" width="2" height="2.4">
          <feGaussianBlur stdDeviation="17" />
        </filter>
        <filter id="floating-tile" x="-.6" y="-.6" width="2.2" height="2.4">
          <feDropShadow dx="0" dy="7" stdDeviation="7" floodColor="#184eb9" floodOpacity=".13" />
        </filter>
        <pattern id="grid" width="40" height="22" patternUnits="userSpaceOnUse">
          <path d="M0 0l40 22M40 0 0 22" stroke="#fff" strokeWidth=".7" opacity=".58" />
        </pattern>
        <path
          id="plate"
          d="M-163-14 -24-90Q0-103 24-90L163-14Q187 0 163 14L24 90Q0 103-24 90L-163 14Q-187 0-163-14Z"
        />
        <path
          id="edge"
          d="M-175 0V23Q-175 30-163 37L-24 113Q0 126 24 113L163 37Q175 30 175 23V0Q175 7 163 14L24 90Q0 103-24 90L-163 14Q-175 7-175 0Z"
        />
        <g id="circuit">
          <path
            d="M-15 203 71 250H124L218 301M-20 312 44 277H105L187 232M-12 357 72 311H128L231 368M148 520V475L276 405M36 484 171 410V367M86 10V45L245 132M200 14V52L313 114"
            stroke="currentColor"
          />
          <path d="M82 120V165L224 243M82 391V348L213 276" stroke="#538cff" strokeWidth="1.7" />
          <path
            className="sync-pulse"
            d="M82 120V165L224 243M82 391V348L213 276"
            stroke="#0755f5"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="12 194"
          />
          {[
            [71, 250],
            [105, 277],
            [128, 311],
            [171, 410],
            [148, 475],
            [200, 52],
            [86, 45],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="3" fill="var(--home-bg)" stroke="currentColor" />
          ))}
          <path
            d="M51 211h10m-5-5v10M152 72h10m-5-5v10M195 453h10m-5-5v10M17 416h10m-5-5v10"
            stroke="#70a2fa"
            strokeWidth="1.5"
          />
          <g fill="#095eff" stroke="#b9d7ff" strokeWidth="4">
            <circle cx="82" cy="165" r="6" />
            <circle cx="82" cy="348" r="6" />
          </g>
        </g>
      </defs>
      <use href="#circuit" />
      <use href="#circuit" transform="translate(680) scale(-1 1)" />
      {endpoints.map(({ x, y, icon, slug, label }) => (
        <g key={slug} transform={`translate(${x} ${y})`}>
          <a href={`/docs/guides/${slug}`} aria-label={label}>
            <rect
              x="-32"
              y="-32"
              width="64"
              height="64"
              rx="16"
              fill="var(--tile)"
              stroke="currentColor"
              filter="url(#floating-tile)"
            />
            <path
              d={icon}
              stroke="var(--blue)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text y={y < 200 ? -47 : 57} textAnchor="middle" fill="var(--blue)">
              {label} ↗
            </text>
          </a>
        </g>
      ))}
      <g transform="translate(340 334)">
        <use href="#plate" y="42" fill="#1151c9" opacity=".29" filter="url(#soft-shadow)" />
        <use href="#edge" fill="url(#metal)" stroke="#97b1e7" />
        <use href="#plate" fill="#f3f8ff" stroke="white" strokeWidth="2" />
        <use href="#plate" transform="scale(.91)" fill="#bfdcff" stroke="#8eb6ff" />
        <use href="#plate" transform="scale(.84)" fill="url(#grid)" />
        <g transform="translate(-152 32) skewY(29)" fill="#0c5dff">
          {[0, 10, 20].map((x) => (
            <circle key={x} cx={x} r="3.2" stroke="white" />
          ))}
        </g>
        <path d="M67 78l83-45" stroke="#6b8bcb" strokeWidth="5" strokeLinecap="round" />
        <path d="M67 78l45-24" stroke="#0755f5" strokeWidth="4" strokeLinecap="round" />
      </g>
      {[245, 150].map((y) => (
        <g key={y} transform={`translate(340 ${y})`}>
          <path d="M-154 0v90L0 175 154 90V0Z" fill="url(#beam)" />
          {[-154, -118, -82, -46, 0, 46, 82, 118, 154].map((x) => (
            <g key={x} transform={`translate(${x} ${85 - Math.abs(x) * 0.55})`}>
              <path d="M0 0V89" stroke="#308dff" strokeDasharray="3 4" />
              <circle cy="89" r="3" fill="#fff" stroke="#2082ff" />
            </g>
          ))}
          <use href="#plate" y="42" fill="#0655e1" opacity=".34" filter="url(#soft-shadow)" />
          <use href="#edge" fill={y === 150 ? "url(#casing)" : "url(#glass)"} stroke="#458eff" />
          <use
            href="#plate"
            fill={y === 150 ? "url(#top)" : "url(#glass)"}
            stroke="#a3e4ff"
            strokeWidth="2"
          />
          <use
            href="#plate"
            transform="scale(.94)"
            stroke="white"
            strokeOpacity=".55"
            fill={y === 150 ? "none" : "url(#grid)"}
          />
        </g>
      ))}
      <image
        aria-hidden="true"
        href="/brand/logo.svg"
        x="-112"
        y="-112"
        width="224"
        height="224"
        transform="matrix(.59 .32 -.59 .32 340 150)"
        style={{ filter: "brightness(0) invert(1)" }}
      />
    </svg>
  );
}
