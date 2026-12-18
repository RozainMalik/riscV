const base = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const IconBuild = () => (
  <svg {...base}>
    <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />
  </svg>
);
export const IconPlay = () => (
  <svg {...base}>
    <path d="M7 4v16l13-8z" fill="currentColor" />
  </svg>
);
export const IconPause = () => (
  <svg {...base}>
    <rect x="6" y="4" width="4" height="16" fill="currentColor" />
    <rect x="14" y="4" width="4" height="16" fill="currentColor" />
  </svg>
);
export const IconStep = () => (
  <svg {...base}>
    <path d="M5 5v14l9-7z" fill="currentColor" />
    <path d="M18 5v14" />
  </svg>
);
export const IconBack = () => (
  <svg {...base}>
    <path d="M19 5v14l-9-7z" fill="currentColor" />
    <path d="M6 5v14" />
  </svg>
);
export const IconReset = () => (
  <svg {...base}>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <path d="M3 3v6h6" />
  </svg>
);
export const IconHelp = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14" />
    <circle cx="12" cy="17.5" r=".6" fill="currentColor" />
  </svg>
);
export const Logo = () => (
  <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
    <rect x="6" y="6" width="20" height="20" rx="4" fill="var(--panel-2)" stroke="var(--accent)" strokeWidth="2" />
    <path d="M11 21V11h5a3 3 0 0 1 0 6h-5m5 0 4 4" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path
      d="M2 11h4M2 16h4M2 21h4M26 11h4M26 16h4M26 21h4M11 2v4M16 2v4M21 2v4M11 26v4M16 26v4M21 26v4"
      stroke="var(--accent-2)"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);
