import type { ReactElement } from 'react';

/**
 * Top-down token sprites, drawn facing right (0deg). Because they're seen from above,
 * rotating them points the nose any way the token is travelling, which emoji can't do
 * (each platform draws them facing a different way).
 */

const OUT = '#141a26';

const SPRITES: Record<string, ReactElement> = {
  car: (
    <>
      {[-14, 7].map((x) => [-15.5, 11.5].map((y) => <rect key={`${x}${y}`} x={x} y={y} width="8" height="4" rx="1.5" fill="#111" />))}
      <path d="M-19 -6 Q-19 -12 -12 -12 L10 -12 Q20 -11 21 -4 L21 4 Q20 11 10 12 L-12 12 Q-19 12 -19 6 Z" fill="#e03a3a" stroke={OUT} strokeWidth="2" strokeLinejoin="round" />
      <path d="M2 -9.5 L10 -7.5 L10 7.5 L2 9.5 Z" fill="#9fd3ff" stroke={OUT} strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="-11" y="-9" width="13" height="18" rx="3" fill="#ff6b5e" />
      <path d="M-11 -7.5 L-14.5 -6 L-14.5 6 L-11 7.5 Z" fill="#9fd3ff" stroke={OUT} strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M12 -3 L19 -3 M12 3 L19 3" stroke="#b02424" strokeWidth="1.2" />
      <circle cx="18.5" cy="-7.8" r="2.4" fill="#ffe38a" stroke={OUT} strokeWidth="0.8" />
      <circle cx="18.5" cy="7.8" r="2.4" fill="#ffe38a" stroke={OUT} strokeWidth="0.8" />
    </>
  ),
  ship: (
    <>
      <path d="M-20 -9 L7 -9 Q19 -9 23 0 Q19 9 7 9 L-20 9 Q-22.5 0 -20 -9 Z" fill="#1f4e8c" stroke={OUT} strokeWidth="2" strokeLinejoin="round" />
      <path d="M-17.5 -6 L7 -6 Q15 -6 18.5 0 Q15 6 7 6 L-17.5 6 Z" fill="#e9e4d8" />
      <rect x="-13" y="-4.8" width="18" height="9.6" rx="2" fill="#fff" stroke="#5b6475" strokeWidth="1" />
      <rect x="3" y="-4" width="2" height="8" fill="#7fb6e8" />
      {[-8, -1.5].map((x) => (
        <g key={x}>
          <circle cx={x} cy="0" r="3.3" fill="#e03a3a" stroke={OUT} strokeWidth="1.2" />
          <circle cx={x} cy="0" r="1.4" fill="#222" />
        </g>
      ))}
    </>
  ),
  jet: (
    <>
      <path d="M4 -2 L-7 -22 L-12 -22 L-6 -2 Z M4 2 L-7 22 L-12 22 L-6 2 Z" fill="#b9c6d6" stroke={OUT} strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M-14 -2 L-20 -10 L-23 -10 L-20 -2 Z M-14 2 L-20 10 L-23 10 L-20 2 Z" fill="#b9c6d6" stroke={OUT} strokeWidth="1.6" strokeLinejoin="round" />
      <path
        d="M-21 -3.2 L13 -3.2 Q23 -2.5 23.5 0 Q23 2.5 13 3.2 L-21 3.2 Q-23 0 -21 -3.2 Z"
        fill="#eef2f7"
        stroke={OUT}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <ellipse cx="16" cy="0" rx="4.2" ry="1.8" fill="#3a6ea5" />
      <path d="M-18 0 L10 0" stroke="#e03a3a" strokeWidth="1.4" />
    </>
  ),
  helicopter: (
    <>
      <path d="M-5 -10.5 L13 -10.5 M-5 10.5 L13 10.5" stroke="#333" strokeWidth="2" strokeLinecap="round" />
      <rect x="-23" y="-2" width="20" height="4" rx="2" fill="#e0a800" stroke={OUT} strokeWidth="1.5" />
      <path d="M-21 -7 L-21 7" stroke="#333" strokeWidth="2.2" strokeLinecap="round" />
      <ellipse cx="3" cy="0" rx="13" ry="9" fill="#f2c21b" stroke={OUT} strokeWidth="2" />
      <path d="M8 -6.5 Q17 -5.5 17 0 Q17 5.5 8 6.5 Q11 0 8 -6.5 Z" fill="#9fd3ff" stroke={OUT} strokeWidth="1.2" strokeLinejoin="round" />
      <g transform="translate(2 0)">
        <g className="rotor">
          <path d="M-22 -6 L22 6 M-6 22 L6 -22" stroke="#222" strokeWidth="2.6" strokeLinecap="round" opacity="0.85" />
          <circle r="2.4" fill="#444" />
        </g>
      </g>
    </>
  ),
};

/** Heading of play along each side of the board: bottom row runs left, then up, right, down. */
const SIDE_FACING = [180, -90, 0, 90];
export const restFacing = (space: number) => SIDE_FACING[Math.floor(space / 9) % 4];

export function TokenSprite({ token, facing = -45, className = '' }: { token: string; facing?: number; className?: string }) {
  return (
    <svg className={`sprite ${className}`} viewBox="-25 -25 50 50" aria-hidden="true" style={{ transform: `rotate(${facing}deg)` }}>
      {SPRITES[token] ?? <circle r="12" fill="#ccc" />}
    </svg>
  );
}
