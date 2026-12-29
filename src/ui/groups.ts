import { DEED_BY_ID, type ColorSet } from '../data/game';
import type { Fx } from '../engine/engine';

export interface SoldOut {
  color: ColorSet;
  /** The bonus every property in the group gets. */
  levels: Extract<Fx, { kind: 'level' }>[];
  text: string;
}

/** The color group whose last property has just been bought, whoever owns the others. */
export function soldOut(fx: Fx[]): SoldOut | null {
  const bought = fx.find((f) => f.kind === 'built');
  const news = fx.find((f) => f.kind === 'fanfare');
  if (!bought || !news) return null;
  const { color } = DEED_BY_ID[bought.deed];
  const levels = fx.filter((f) => f.kind === 'level').filter((f) => DEED_BY_ID[f.deed].color === color);
  return { color, levels, text: news.text };
}

// The banner for a group waits until its block party is over. The board knows when that is, and
// the layer that shows banners asks here.
let waiting = -1;
let show: (text: string) => void = () => {};

/** The banner for this action will come later, with `announce`. */
export const holdBanner = (stamp: number) => void (waiting = stamp);
export const bannerHeld = (stamp: number) => waiting === stamp;
export const announce = (text: string) => show(text);
export function onAnnounce(fn: (text: string) => void) {
  show = fn;
  return () => {
    if (show === fn) show = () => {};
  };
}
