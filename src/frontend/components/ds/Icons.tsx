import React from 'react';

type IconProps = { className?: string; size?: number };

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
});

export const IconHome = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
  </svg>
);

export const IconBuilding = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="4" y="3" width="16" height="18" rx="1" />
    <path d="M9 21v-4h6v4M9 7h.01M9 11h.01M15 7h.01M15 11h.01" />
  </svg>
);

export const IconWallet = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M16 3H5a2 2 0 0 0-2 2v2h16" />
    <circle cx="16" cy="13.5" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);

export const IconCreditCard = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="2.5" y="5" width="19" height="14" rx="2" />
    <path d="M2.5 10h19" />
    <path d="M6 15h4" />
  </svg>
);

export const IconFileText = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M6 2.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1Z" />
    <path d="M14 2.5V7h4" />
    <path d="M8 12h8M8 16h5" />
  </svg>
);

export const IconClipboard = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <rect x="5" y="4" width="14" height="17" rx="2" />
    <path d="M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" />
    <path d="M8.5 11h7M8.5 15h4" />
  </svg>
);

export const IconLink = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M9.5 14.5 14.5 9.5" />
    <path d="M11 6.5 12.4 5a3.5 3.5 0 0 1 5 5l-1.5 1.4" />
    <path d="M13 17.5 11.6 19a3.5 3.5 0 0 1-5-5l1.5-1.4" />
  </svg>
);

export const IconBarChart = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);

export const IconReceipt = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M6 2.5h12v18l-2.5-1.5L13 20.5l-2.5-1.5L8 20.5l-2-1.5Z" />
    <path d="M9 7h6M9 11h6" />
  </svg>
);

export const IconBank = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3 10 12 4l9 6" />
    <path d="M4 10h16v2H4zM6 12v7M10 12v7M14 12v7M18 12v7" />
    <path d="M3 21h18" />
  </svg>
);

export const IconPiggyBank = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M4.5 10.5C4.5 7 8 5 12 5c2 0 3.6.6 4.8 1.5L20 6l-.6 2.6c.4.8.6 1.7.6 2.7 0 3.6-3.8 6.2-8.5 6.2S3 15 3 11.4c0-.3 0-.6.1-.9" />
    <path d="M8 18v2M14 18v2M10 10.5h.01" />
  </svg>
);

export const IconTarget = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
  </svg>
);

export const IconRepeat = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M17 2l4 4-4 4" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <path d="M7 22l-4-4 4-4" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
  </svg>
);

export const IconZap = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
  </svg>
);

export const IconTrendingUp = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3 17l6-6 4 4 8-8" />
    <path d="M17 7h4v4" />
  </svg>
);

export const IconUpload = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 16V4M7 8l5-5 5 5" />
    <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
  </svg>
);

export const IconPercent = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M5 19 19 5" />
    <circle cx="7" cy="7" r="2.2" />
    <circle cx="17" cy="17" r="2.2" />
  </svg>
);

export const IconSettings = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </svg>
);

export const IconLogout = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="M16 17l5-5-5-5" />
    <path d="M21 12H9" />
  </svg>
);

export const IconChevronLeft = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M15 18l-6-6 6-6" />
  </svg>
);

export const IconChevronDown = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

export const IconPlus = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconCheck = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

export const IconTrash = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className}>
    <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0-.8 13.6a1 1 0 0 1-1 .9H6.8a1 1 0 0 1-1-.9L5 6" />
  </svg>
);

export const IconDotsGrip = ({ className, size = 18 }: IconProps) => (
  <svg {...base(size)} className={className} strokeWidth={0} fill="currentColor">
    <circle cx="9" cy="6" r="1.3" />
    <circle cx="15" cy="6" r="1.3" />
    <circle cx="9" cy="12" r="1.3" />
    <circle cx="15" cy="12" r="1.3" />
    <circle cx="9" cy="18" r="1.3" />
    <circle cx="15" cy="18" r="1.3" />
  </svg>
);
