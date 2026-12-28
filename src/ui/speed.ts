import { useEffect, useState } from 'react';

/**
 * How fast animations play. Each one is timed for 1; this is the one place to change them all.
 * Reading time (messages) and the auction clock are not animations, and keep their own time.
 */

/** How fast pieces move, against the timings their moves are written with. */
export const PACE = 1.5;
/** Covering the distance runs this much faster again than setting off and stopping. */
export const TRAVEL = 4 / 3;

/** What a player can choose on the menu's slider, kept on their device like the sound setting. */
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const KEY = 'monopoly-banker-speed';
let current = (() => {
  try {
    const saved = Number(localStorage.getItem(KEY));
    return SPEEDS.includes(saved) ? saved : 1;
  } catch {
    return 1;
  }
})();
const listeners = new Set<(speed: number) => void>();

export const animationSpeed = () => current;
export function setAnimationSpeed(speed: number) {
  current = speed;
  try {
    localStorage.setItem(KEY, String(speed));
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((fn) => fn(speed));
}
/** Hear about the speed now and whenever it changes. Returns a function that stops it. */
export function onAnimationSpeed(fn: (speed: number) => void) {
  listeners.add(fn);
  fn(current);
  return () => void listeners.delete(fn);
}
export function useAnimationSpeed() {
  const [speed, set] = useState(current);
  useEffect(() => onAnimationSpeed(set), []);
  return speed;
}

/** Real time an effect timed at `ms` takes at the chosen speed. */
export const paced = (ms: number) => ms / current;
/** Run everything animated by CSS or `animate()` inside an element, delays included, at the chosen speed. */
export function paceAll(el: Element | null | undefined, pace = 1) {
  el?.getAnimations({ subtree: true }).forEach((a) => (a.playbackRate = current * pace));
}
