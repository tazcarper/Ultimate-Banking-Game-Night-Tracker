import { describe, expect, it } from 'vitest';
import { replay, type Action } from '../engine/engine';
import { soldOut } from './groups';

const setup = ['car', 'ship', 'jet'].map((token) => ({ name: token, token: token as 'car', color: 'red' }));
const after = (...actions: Action[]) => soldOut(replay(setup, actions).fx);
const buy = (player: number, deed: number): Action => ({ type: 'buy', player, deed });

describe('sold out color groups', () => {
  it('counts a group with different owners, and gives +1', () => {
    const group = after(buy(0, 12), buy(1, 13), buy(2, 14));
    expect(group?.color).toBe('red');
    expect(group?.levels.map((f) => [f.deed, f.from, f.to])).toEqual([12, 13, 14].map((d) => [d, 1, 2]));
  });
  it('counts a group with one owner, and gives +2', () => {
    expect(after(buy(0, 1), buy(0, 2))?.levels.map((f) => f.to)).toEqual([3, 3]);
  });
  it('counts a group finished at auction', () => {
    expect(after(buy(0, 1), { type: 'auctionWin', player: 1, deed: 2, price: 60 })?.color).toBe('brown');
  });
  it('waits for the last property', () => {
    expect(after(buy(0, 12), buy(1, 13))).toBeNull();
  });
  it('ignores what happens after the sale', () => {
    expect(after(buy(0, 1), buy(1, 2), { type: 'setTurn', player: 1 })).toBeNull();
  });
});
