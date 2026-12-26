import { describe, expect, it } from 'vitest';
import { drawFirst, startingWith, swapSeats } from './turnOrder';

describe('turn order', () => {
  it('keeps the seating but starts from whoever goes first', () => {
    expect(startingWith(['car', 'jet', 'ship', 'helicopter'], 'ship')).toEqual(['ship', 'helicopter', 'car', 'jet']);
    expect(startingWith(['car', 'jet'], 'car')).toEqual(['car', 'jet']);
  });

  it('swaps two seats and leaves the rest alone', () => {
    const seats = ['a', 'b', 'c', 'd'];
    expect(swapSeats(seats, 0, 2)).toEqual(['c', 'b', 'a', 'd']);
    expect(seats).toEqual(['a', 'b', 'c', 'd']);
  });

  it('can draw anyone, and a reroll lands on someone else', () => {
    const seen = (not: number | null) => [...new Set(Array.from({ length: 400 }, () => drawFirst(4, not)))].sort();
    expect(seen(null)).toEqual([0, 1, 2, 3]);
    expect(seen(2)).toEqual([0, 1, 3]);
    expect(drawFirst(2, 0)).toBe(1);
  });
});
