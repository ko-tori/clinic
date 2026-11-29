import React from 'react';

const C_PATH =
  'M 27.68 -6.8 A 28.5 28.5 0 1 0 27.68 6.8 L 13.93 6.8 A 15.5 15.5 0 1 1 13.93 -6.8 Z';

export default function CcucLogo({ className = 'w-10 h-10' }) {
  return (
    <svg
      viewBox="0 0 200 200"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="CCUC Logo"
    >
      <circle cx="100" cy="100" r="95" fill="#ffffff" />
      <circle
        cx="100"
        cy="100"
        r="91"
        fill="none"
        stroke="#18181b"
        strokeWidth="3"
      />
      <g fill="#18181b">
        <path d={C_PATH} transform="translate(75.5 75.5)" />
        <path d={C_PATH} transform="translate(124.5 75.5)" />
        <path d={C_PATH} transform="translate(75.5 124.5) rotate(-90)" />
        <path d={C_PATH} transform="translate(124.5 124.5)" />
      </g>
    </svg>
  );
}
