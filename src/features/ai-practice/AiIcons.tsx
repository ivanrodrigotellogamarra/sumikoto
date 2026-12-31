import React from 'react';

export const IconCallWaves: React.FC = () => (
  <svg
    width="17"
    height="17"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M5 10v4" />
    <path d="M9.5 6.5v11" />
    <path d="M14.5 9v6" />
    <path d="M19 7v10" />
  </svg>
);

export const IconMic: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
    <path d="M12 18v3" />
  </svg>
);

export const IconMicOff: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="3" y1="3" x2="21" y2="21" />
    <path d="M9 9v2a3 3 0 0 0 5.12 2.12" />
    <path d="M15 9.34V6a3 3 0 0 0-5.94-.6" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 11.12 4.58" />
    <path d="M12 18v3" />
  </svg>
);

export const IconStop: React.FC = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" rx="2.5" />
  </svg>
);

export const IconRefresh: React.FC = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <polyline points="21 3 21 9 15 9" />
  </svg>
);

export const IconClose: React.FC = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

export const IconEdit: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
  </svg>
);

export const IconCopy: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="9" y="9" width="11" height="12" rx="2.2" />
    <path d="M5 15V6a2.2 2.2 0 0 1 2.2-2.2H15" />
  </svg>
);

export const IconCheck: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

export const IconVolumeOn: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
);

export const IconVolumeOff: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <line x1="22" y1="9" x2="16" y2="15" />
    <line x1="16" y1="9" x2="22" y2="15" />
  </svg>
);

export const IconGear: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="1" y1="14" x2="7" y2="14" />
    <line x1="9" y1="8" x2="15" y2="8" />
    <line x1="17" y1="16" x2="23" y2="16" />
  </svg>
);

export const IconWifi: React.FC<{ online?: boolean }> = ({ online = true }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <g opacity={online ? 1 : 0.48}>
      <path d="M2.2 8.8a14.2 14.2 0 0 1 19.6 0" />
      <path d="M5.4 12.2a9.5 9.5 0 0 1 13.2 0" />
      <path d="M8.8 15.6a4.8 4.8 0 0 1 6.4 0" />
      <circle cx="12" cy="19.2" r="1.45" fill="currentColor" stroke="none" />
    </g>
    {!online ? <line x1="3" y1="3" x2="21" y2="21" strokeWidth="2.1" /> : null}
  </svg>
);

export const IconPause: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
    <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
  </svg>
);

export const IconPlay: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M7 4.5v15a1 1 0 0 0 1.52.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5Z" />
  </svg>
);

export const IconSkipBack: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="4" y="5" width="2.8" height="14" rx="1" />
    <path d="M19.2 5.4v13.2a.9.9 0 0 1-1.4.74l-9.6-6.6a.9.9 0 0 1 0-1.48l9.6-6.6a.9.9 0 0 1 1.4.74Z" />
  </svg>
);

export const IconSkipForward: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="17.2" y="5" width="2.8" height="14" rx="1" />
    <path d="M4.8 5.4v13.2a.9.9 0 0 0 1.4.74l9.6-6.6a.9.9 0 0 0 0-1.48l-9.6-6.6a.9.9 0 0 0-1.4.74Z" />
  </svg>
);

export const IconThinking: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3a6 6 0 0 0-3.8 10.65c.65.54 1.05 1.32 1.15 2.16L9.5 17h5l.15-1.19c.1-.84.5-1.62 1.15-2.16A6 6 0 0 0 12 3Z" />
    <path d="M9.5 20h5" />
    <path d="M10.5 22h3" />
  </svg>
);

export const IconNoiseSuppress: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M3 12h2" />
    <path d="M8 7v10" />
    <path d="M12 4v16" />
    <path d="M16 7v10" />
    <path d="M19 12h2" />
  </svg>
);

export const IconCamera: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2.5" y="6" width="13.5" height="12" rx="2.4" />
    <path d="m16 10 5.5-3v10L16 14Z" />
  </svg>
);

export const IconCameraOff: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="2.5" y1="2.5" x2="21.5" y2="21.5" />
    <path d="M10.5 6H13.6a2.4 2.4 0 0 1 2.4 2.4v2.1" />
    <path d="M16 10l5.5-3v10l-3.1-1.7" />
    <path d="M16 15.6A2.4 2.4 0 0 1 13.6 18H4.9A2.4 2.4 0 0 1 2.5 15.6V8.4A2.4 2.4 0 0 1 4.9 6h1.2" />
  </svg>
);

export const IconSwitchCamera: React.FC = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M20 7h-5l1.8-1.8" />
    <path d="M4 17h5l-1.8 1.8" />
    <path d="M4 12a8 8 0 0 1 13.6-5.7" />
    <path d="M20 12a8 8 0 0 1-13.6 5.7" />
  </svg>
);

export const IconExpandCam: React.FC = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

export const IconScreenShare: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2.5" y="4" width="19" height="13" rx="2.2" />
    <path d="M8.5 20h7" />
    <path d="M12 17v3" />
    <path d="m9.5 10.5 2.5-2.5 2.5 2.5" />
    <path d="M12 8v5.5" />
  </svg>
);

export const IconScreenShareOff: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="2.5" y1="2.5" x2="21.5" y2="21.5" />
    <path d="M9 4h10.3A2.2 2.2 0 0 1 21.5 6.2v8.6a2.2 2.2 0 0 1-.8 1.7" />
    <path d="M17.5 17H4.7A2.2 2.2 0 0 1 2.5 14.8V6.2c0-.6.2-1.1.6-1.5" />
    <path d="M8.5 20h7" />
    <path d="M12 17v3" />
  </svg>
);

export const IconCaptions: React.FC = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.95"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
    <path d="M10.2 10.3a2 2 0 1 0 0 3.4" />
    <path d="M17.2 10.3a2 2 0 1 0 0 3.4" />
  </svg>
);

export const IconEye: React.FC<{ off?: boolean }> = ({ off }) => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {off ? (
      <>
        <path d="M3 3l18 18" />
        <path d="M10.58 10.58a2 2 0 0 0 2.83 2.83" />
        <path d="M9.88 4.24A10.9 10.9 0 0 1 12 4c5 0 9.27 3.11 11 8-0.61 1.72-1.57 3.24-2.78 4.44" />
        <path d="M6.61 6.61C4.62 8 3.09 9.85 2 12c1.73 4.89 6 8 10 8 1.54 0 3.03-.31 4.39-.88" />
      </>
    ) : (
      <>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    )}
  </svg>
);

export const IconAutoRoute: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="17 2 21 6 17 10" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <polyline points="7 22 3 18 7 14" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
  </svg>
);
