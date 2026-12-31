import React from 'react';

export const BrandMark: React.FC<{ className?: string; light?: boolean; size?: number }> = ({
  className = '',
  light = false,
  size = 28,
}) => {
  const cupColor = light ? '#F8F5EE' : '#174A3A';
  const accent = '#D6A65D';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M15 7c0 2.5 1.8 3.2 1.8 5.5S15 15.2 15 17"
        stroke={accent}
        strokeWidth="2.2"
        strokeLinecap="round"
        className="steam-anim"
      />
      <path
        d="M21 5c0 2.5 1.8 3.2 1.8 5.5S21 13.2 21 15"
        stroke={accent}
        strokeWidth="2.2"
        strokeLinecap="round"
        className="steam-anim"
      />
      <path
        d="M8 20h18v4.5c0 5-4 9-9 9s-9-4-9-9V20z"
        stroke={cupColor}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M26 22h2.8c2.4 0 4.2 1.7 4.2 3.8s-1.8 3.7-4.2 3.7H26"
        stroke={cupColor}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path d="M6 36h22" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
};
