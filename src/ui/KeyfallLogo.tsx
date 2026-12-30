import type { CSSProperties } from 'react';

interface KeyfallLogoProps {
  size?: 'sm' | 'md';
  showLed?: boolean;
  ledStatic?: boolean;
  ledStyle?: CSSProperties;
  ledTitle?: string;
}

export function KeyfallLogo({
  size = 'md',
  showLed = false,
  ledStatic = true,
  ledStyle,
  ledTitle,
}: KeyfallLogoProps) {
  const iconPx = size === 'sm' ? 22 : 26;
  return (
    <span className={`kf-logo kf-logo--${size}`}>
      <svg
        className="kf-logo-mark"
        width={iconPx}
        height={iconPx}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <path d="M4.5 5H10.5L8.2 21.5H2.2L4.5 5Z" fill="#F4F2ED" />
        <path d="M18.2 5H25.2L14.8 16.5L10.6 14L18.2 5Z" fill="#F4F2ED" />
        <path d="M15.4 13.8L25.4 22.8H18.4L11.4 16.1L15.4 13.8Z" fill="#38BDF8" />
        <path d="M23 5H29L27.5 15.2H21.5L23 5Z" fill="#FF3D2E" opacity="0.92" />
        <rect x="2" y="25.5" width="28" height="3.2" rx="1" fill="#FF3D2E" />
      </svg>
      <span className="kf-logo-word">
        <span className="kf-logo-key">KEY</span>
        <span className="kf-logo-fall">FALL</span>
      </span>
      {showLed && (
        <span
          className="kf-bpm-led"
          style={ledStyle}
          data-static={ledStatic}
          title={ledTitle}
          aria-hidden="true"
        />
      )}
    </span>
  );
}
