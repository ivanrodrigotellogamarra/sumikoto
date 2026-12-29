import React, { useEffect, useRef, useState } from 'react';

interface AudioSpeakerIconProps {
  className?: string;
}

export const AudioSpeakerIcon: React.FC<AudioSpeakerIconProps> = ({ className }) => (
  <svg
    className={className}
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

interface AudioSpeakButtonProps {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  children?: React.ReactNode;
}

export const AudioSpeakButton: React.FC<AudioSpeakButtonProps> = ({
  onClick,
  title = 'Escuchar pronunciación',
  ariaLabel,
  className = 'srs-audio-btn',
  disabled = false,
  children,
}) => {
  const [speaking, setSpeaking] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <button
      type="button"
      className={`${className} ${speaking ? 'is-speaking' : ''}`.trim()}
      title={title}
      aria-label={ariaLabel || title}
      disabled={disabled}
      onClick={(e) => {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        setSpeaking(true);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setSpeaking(false);
        }, 850);
        onClick(e);
      }}
    >
      <AudioSpeakerIcon className="audio-speaker-svg" />
      {children}
    </button>
  );
};
