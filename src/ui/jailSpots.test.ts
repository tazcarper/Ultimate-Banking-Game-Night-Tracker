import { describe, expect, it } from 'vitest';
import { LOT_SHIFT, LOT_WIDTH, bayOf, inmateSpot, visitorSpot } from './jailSpots';

const square = { x: 50, y: 50, w: 100, h: 100 };

describe('places on the Jail corner', () => {
  it.each([1, 2, 3, 4])('gives each of %i pieces a bay of its own, inside the fence', (count) => {
    const spots = Array.from({ length: count }, (_, i) => inmateSpot(square, count, i));
    const half = (LOT_WIDTH * 100) / 2;
    const [cx, cy] = [50 + LOT_SHIFT * 100, 50 - LOT_SHIFT * 100];
    spots.forEach((a, i) => {
      expect(Math.abs(a.x - cx) + a.size / 2).toBeLessThan(half);
      expect(Math.abs(a.y - cy) + a.size / 2).toBeLessThan(half);
      for (const b of spots.slice(i + 1)) expect(Math.max(Math.abs(a.x - b.x) - a.size * 0.9, Math.abs(a.y - b.y) - a.size)).toBeGreaterThan(-0.5);
    });
  });
  it('fills bays in the same order whether three or four are in', () => {
    for (const i of [0, 1, 2]) expect(bayOf(3, i)).toEqual(bayOf(4, i));
  });
  it('keeps visitors outside the fence, and apart from each other', () => {
    const { x, size } = visitorSpot(square);
    expect(x + size / 2).toBeLessThan(50 + LOT_SHIFT * 100 - (LOT_WIDTH * 100) / 2);
    expect(visitorSpot(square, 0).y - visitorSpot(square, 1).y).toBeGreaterThan(size);
  });
});
