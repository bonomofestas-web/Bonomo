// Logos oficiais (coloridos) dos aplicativos externos da central de Aplicativos.
// Usar só como identificação da integração com cada serviço.
import React, { useId } from 'react';

type P = { size?: number };

export const GoogleDriveLogo: React.FC<P> = ({ size = 24 }) => (
  <svg width={size} height={size * (78 / 87.3)} viewBox="0 0 87.3 78" aria-label="Google Drive" role="img">
    <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da" />
    <path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47" />
    <path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335" />
    <path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d" />
    <path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc" />
    <path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00" />
  </svg>
);

export const GoogleAdsLogo: React.FC<P> = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 192 192" aria-label="Google Ads" role="img">
    <line x1="58" y1="146" x2="96" y2="46" stroke="#FBBC04" strokeWidth="44" strokeLinecap="round" />
    <line x1="96" y1="46" x2="140" y2="146" stroke="#4285F4" strokeWidth="44" strokeLinecap="round" />
    <circle cx="52" cy="146" r="24" fill="#34A853" />
  </svg>
);

export const MetaLogo: React.FC<P> = ({ size = 24 }) => {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-label="Meta" role="img">
      <defs>
        <linearGradient id={`${id}-m`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0064E1" />
          <stop offset="0.6" stopColor="#0073EE" />
          <stop offset="1" stopColor="#0082FB" />
        </linearGradient>
      </defs>
      <path
        d="M50 50 C40 30 30 24 22 24 C12 24 6 36 6 52 C6 66 12 76 22 76 C32 76 40 66 50 50 C60 34 68 24 78 24 C88 24 94 36 94 52 C94 66 88 76 78 76 C68 76 60 66 50 50 Z"
        fill="none"
        stroke={`url(#${id}-m)`}
        strokeWidth="11"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const InstagramLogo: React.FC<P> = ({ size = 24 }) => {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-label="Instagram" role="img">
      <defs>
        <radialGradient id={`${id}-ig`} cx="0.3" cy="1.07" r="1.3">
          <stop offset="0" stopColor="#FFDD55" />
          <stop offset="0.1" stopColor="#FFDD55" />
          <stop offset="0.5" stopColor="#FF543E" />
          <stop offset="1" stopColor="#C837AB" />
        </radialGradient>
        <radialGradient id={`${id}-ig2`} cx="-0.17" cy="0.07" r="0.6">
          <stop offset="0" stopColor="#3771C8" />
          <stop offset="0.13" stopColor="#3771C8" />
          <stop offset="1" stopColor="#6600FF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" rx="24" fill={`url(#${id}-ig)`} />
      <rect width="100" height="100" rx="24" fill={`url(#${id}-ig2)`} />
      <rect x="22" y="22" width="56" height="56" rx="16" fill="none" stroke="#fff" strokeWidth="7" />
      <circle cx="50" cy="50" r="13.5" fill="none" stroke="#fff" strokeWidth="7" />
      <circle cx="67.5" cy="32.5" r="4.2" fill="#fff" />
    </svg>
  );
};

export const FacebookLogo: React.FC<P> = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Facebook" role="img">
    <path
      fill="#0866FF"
      d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"
    />
  </svg>
);
