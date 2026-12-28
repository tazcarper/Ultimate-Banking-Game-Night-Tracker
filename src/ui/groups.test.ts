import { describe, expect, it } from 'vitest';
import { SET_MEMBERS } from '../data/game';
import { completed } from './groups';

const [a, b, c] = SET_MEMBERS.red;
const owners = (...o: (number | null)[]) => new Map<number, number | null>([a, b, c].map((d, i) => [d, o[i] ?? null]));

describe('completed color groups', () => {
  it('counts a group once one player has all of it', () => {
    expect(completed(owners(0, 0, null), owners(0, 0, 0))).toEqual(['red']);
  });
  it('ignores a group that is sold to different players', () => {
    expect(completed(owners(0, 1, null), owners(0, 1, 0))).toEqual([]);
  });
  it('counts a group finished by a swap', () => {
    expect(completed(owners(0, 0, 1), owners(0, 0, 0))).toEqual(['red']);
  });
  it('does not celebrate the same group again, or an empty one', () => {
    expect(completed(owners(0, 0, 0), owners(0, 0, 0))).toEqual([]);
    expect(completed(owners(0, 0, 0), owners(null, null, null))).toEqual([]);
  });
});
