import { useId } from 'react';

interface RollLogoProps {
  size?: number;
  className?: string;
}

/**
 * Logo Resmi "Rol Transaksi":
 * Lingkaran kuning emas metalik (#FACC15 -> #F59E0B -> #B45309)
 * dengan bingkai cincin tipis #FEF08A dan huruf "R" klasik-elegan.
 */
export function RollLogo({ size = 36, className = '' }: RollLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `rollGold_${uid}`;
  const sheenId = `rollSheen_${uid}`;
  const shadowId = `rollShadow_${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="Logo Rol Transaksi"
    >
      <defs>
        <linearGradient id={gradId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FACC15" />
          <stop offset="52%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
        <linearGradient id={sheenId} x1="16" y1="8" x2="48" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF9C3" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#FEF08A" stopOpacity="0" />
        </linearGradient>
        <filter id={shadowId} x="-10%" y="-10%" width="120%" height="125%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#0F294A" floodOpacity="0.22" />
        </filter>
      </defs>

      <g filter={`url(#${shadowId})`}>
        <circle cx="32" cy="32" r="29" fill={`url(#${gradId})`} />
        <circle cx="32" cy="32" r="27.25" stroke="#FEF08A" strokeWidth="1.5" />
        <ellipse cx="32" cy="20" rx="20" ry="11" fill={`url(#${sheenId})`} />
        <circle cx="32" cy="32" r="22.5" stroke="#78350F" strokeOpacity="0.18" strokeWidth="1" />
      </g>

      {/* Huruf "R" klasik-elegan deep navy dengan sorotan putih halus */}
      <path
        d="M21.5 18.5H33.8C39.2 18.5 43.2 21.8 43.2 26.8C43.2 30.6 40.8 33.4 36.8 34.4L44.2 46H37.8L31.2 35.1H26.9V46H21.5V18.5ZM26.9 23.1V30.8H33.2C36 30.8 37.8 29.3 37.8 26.9C37.8 24.5 36 23.1 33.2 23.1H26.9Z"
        fill="#0F294A"
      />
      <path
        d="M21.5 18.5H33.8C39.2 18.5 43.2 21.8 43.2 26.8C43.2 27.1 43.18 27.4 43.14 27.7C42.5 23.1 38.7 20 33.8 20H21.5V18.5Z"
        fill="#FFFFFF"
        fillOpacity="0.45"
      />
    </svg>
  );
}
