import { JAIL_SPACE } from '../data/game';
import type { GameState } from '../engine/engine';

/**
 * Where everything stands on the Jail corner while someone is locked up. The impound lot fills the
 * square, a touch over its outer edges, and visitors park along the left of it. Sizes inside the lot are shares of
 * its width, from its middle, with y towards the bottom of the board.
 */

/** Locked up right now. Just visiting doesn't count, nor does someone who has since moved on. */
export const jailed = (p: GameState['players'][number]) => p.inJail && !p.bankrupt && p.position === JAIL_SPACE;

/** The lot's width, and how far its middle is from the middle of the square, as shares of the square. */
export const LOT_WIDTH = 1.02;
export const LOT_SHIFT = -0.01;

/** The middle of the bays, half the distance from one to the next, and how big one piece, two, or more are. */
export const BAYS = { x: 0, y: 0.12, across: 0.21, down: 0.16, sizes: [0.48, 0.4, 0.28] };

/** Which way a piece's bay is from the middle: two stand side by side, three and four in rows of two. */
export function bayOf(count: number, i: number): [number, number] {
  if (count === 1) return [0, 0];
  if (count === 2) return [i * 2 - 1, 0];
  return [(i % 2) * 2 - 1, i < 2 ? -1 : 1];
}

interface Square {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The piece's place on the board, in px, and its size. */
export function inmateSpot(square: Square, count: number, i: number) {
  const cell = Math.min(square.w, square.h);
  const width = cell * LOT_WIDTH;
  const [dx, dy] = bayOf(count, i);
  return {
    x: square.x + cell * LOT_SHIFT + (BAYS.x + dx * BAYS.across) * width,
    y: square.y - cell * LOT_SHIFT + (BAYS.y + dy * BAYS.down) * width,
    size: BAYS.sizes[Math.min(count, 3) - 1] * width,
  };
}
/** Outside the fence, from the bottom up. */
export function visitorSpot(square: Square, i = 0) {
  const cell = Math.min(square.w, square.h);
  return { x: square.x - cell * 0.67, y: square.y + cell * (0.34 - i * 0.32), size: cell * 0.27 };
}
