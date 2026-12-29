import { describe, expect, it } from 'vitest';
import { neighbours, deedsOnSide } from '../data/game';
import { apply, can, initialState, jailBlock, replay, rentFor, standings, type Action, type GameState, type PlayerSetup } from './engine';

const SETUP: PlayerSetup[] = [
  { name: 'Car', token: 'car', color: 'red' },
  { name: 'Ship', token: 'ship', color: 'blue' },
  { name: 'Jet', token: 'jet', color: 'green' },
];
const run = (...actions: Action[]) => replay(SETUP, actions);
const then = (s: GameState, ...actions: Action[]) => actions.reduce(apply, s);

describe('board data', () => {
  it('finds neighbours across corners and wraps GO', () => {
    expect(neighbours(1)).toEqual([22, 2]);
    expect(neighbours(5)).toEqual([4, 6]);
    expect(neighbours(22)).toEqual([21, 1]);
  });
  it('splits the board into four sides', () => {
    expect(deedsOnSide(0)).toEqual([1, 2, 3, 4, 5]);
    expect(deedsOnSide(1)).toEqual([6, 7, 8, 9, 10, 11]);
    expect(deedsOnSide(2)).toEqual([12, 13, 14, 15, 16, 17]);
    expect(deedsOnSide(3)).toEqual([18, 19, 20, 21, 22]);
  });
});

describe('setup', () => {
  it('starts everyone on 1500', () => {
    const s = initialState(SETUP);
    expect(s.players.map((p) => p.cash)).toEqual([1500, 1500, 1500]);
  });
  it('needs 2 to 4 players', () => {
    expect(() => initialState(SETUP.slice(0, 1))).toThrow();
  });
});

describe('buying and rent', () => {
  it('buys a property at level 1', () => {
    const s = run({ type: 'buy', player: 0, deed: 22 });
    expect(s.players[0].cash).toBe(1100);
    expect(s.props[22]).toEqual({ owner: 0, level: 1 });
  });

  it('cannot buy an owned property or without cash', () => {
    const s = run({ type: 'buy', player: 0, deed: 22 });
    expect(can(s, { type: 'buy', player: 1, deed: 22 })).toBe(false);
  });

  it('charges rent at the current level then raises it', () => {
    const s = run({ type: 'buy', player: 0, deed: 22 }, { type: 'payRent', player: 1, deed: 22 });
    expect(s.players[1].cash).toBe(1200);
    expect(s.players[0].cash).toBe(1400);
    expect(s.props[22].level).toBe(2);
    expect(rentFor(s, 22)).toBe(400);
  });

  it('caps rent at level 5', () => {
    let s = run({ type: 'buy', player: 0, deed: 1 });
    for (let i = 0; i < 4; i++) s = then(s, { type: 'raiseOwn', player: 0, deed: 1 });
    expect(s.props[1].level).toBe(5);
    expect(can(s, { type: 'raiseOwn', player: 0, deed: 1 })).toBe(false);
    s = then(s, { type: 'payRent', player: 1, deed: 1 });
    expect(s.props[1].level).toBe(5);
    expect(s.players[1].cash).toBe(750);
  });

  it('raises rent when landing on your own property', () => {
    const s = run({ type: 'buy', player: 0, deed: 1 }, { type: 'raiseOwn', player: 0, deed: 1 });
    expect(s.props[1].level).toBe(2);
  });

  it('charges no rent and no rise when the owner is in Jail', () => {
    const s = run({ type: 'buy', player: 0, deed: 22 }, { type: 'goToJail', player: 0 }, { type: 'payRent', player: 1, deed: 22 });
    expect(s.players[1].cash).toBe(1500);
    expect(s.props[22].level).toBe(1);
  });
});

describe('colour-set bonus', () => {
  it('gives +2 when one player completes a set', () => {
    const s = run({ type: 'buy', player: 0, deed: 1 }, { type: 'buy', player: 0, deed: 2 });
    expect(s.props[1].level).toBe(3);
    expect(s.props[2].level).toBe(3);
    expect(s.fx.some((f) => f.kind === 'fanfare')).toBe(true);
  });

  it('gives +1 when the set is split', () => {
    const s = run({ type: 'buy', player: 0, deed: 21 }, { type: 'buy', player: 1, deed: 22 });
    expect(s.props[21].level).toBe(2);
    expect(s.props[22].level).toBe(2);
  });

  it('fires when the set is completed at auction', () => {
    const s = run({ type: 'buy', player: 0, deed: 21 }, { type: 'auctionWin', player: 0, deed: 22, price: 120 });
    expect(s.players[0].cash).toBe(1500 - 350 - 120);
    expect(s.props[22].level).toBe(3);
  });

  it('only fires the first time', () => {
    let s = run({ type: 'buy', player: 0, deed: 1 }, { type: 'buy', player: 0, deed: 2 }, { type: 'adjust', player: 0, amount: -1340 });
    // Highway Tax (100) with 40 cash: hand Mediterranean back to the Bank.
    s = then(s, { type: 'event', player: 0, card: 22 }, { type: 'liquidate', deed: 1 });
    expect(s.props[1]).toEqual({ owner: null, level: 1 });
    s = then(s, { type: 'buy', player: 1, deed: 1 });
    expect(s.props[1].level).toBe(1);
    expect(s.props[2].level).toBe(3);
  });
});

describe('GO, Location and Jail', () => {
  it('pays GO salary', () => {
    expect(run({ type: 'go', player: 0 }).players[0].cash).toBe(1700);
  });
  it('charges the Location fee', () => {
    expect(run({ type: 'locationFee', player: 0 }).players[0].cash).toBe(1400);
  });
  it('jails and frees players', () => {
    let s = run({ type: 'goToJail', player: 1 });
    expect(s.players[1].inJail).toBe(true);
    s = then(s, { type: 'payJail', player: 1 });
    expect(s.players[1].inJail).toBe(false);
    expect(s.players[1].cash).toBe(1400);
    s = then(s, { type: 'goToJail', player: 1 }, { type: 'leaveJailFree', player: 1 });
    expect(s.players[1].cash).toBe(1400);
  });
  it('makes a jailed player leave Jail before landing anywhere', () => {
    let s = run({ type: 'buy', player: 0, deed: 5 }, { type: 'buy', player: 1, deed: 1 }, { type: 'goToJail', player: 1 });
    const moves: Action[] = [
      { type: 'buy', player: 1, deed: 2 },
      { type: 'payRent', player: 1, deed: 5 },
      { type: 'raiseOwn', player: 1, deed: 1 },
      { type: 'locationFee', player: 1 },
      { type: 'moveTo', player: 1, space: 2 },
      { type: 'go', player: 1, landed: true },
      { type: 'event', player: 1, card: 1, deed: 1 },
    ];
    for (const a of moves) expect(can(s, a), a.type).toBe(false);
    expect(jailBlock(s, moves[0])).toBe('Ship is in Jail. Leave Jail first.');
    // The others play on, and paying the fine or ending the turn is always allowed.
    expect(can(s, { type: 'buy', player: 2, deed: 2 })).toBe(true);
    expect(can(s, { type: 'payJail', player: 1 })).toBe(true);
    expect(can(s, { type: 'endTurn' })).toBe(true);
    s = then(s, { type: 'payJail', player: 1 });
    for (const a of moves) expect(can(s, a), a.type).toBe(true);
  });
  it('still replays games saved before that rule', () => {
    const s = run({ type: 'goToJail', player: 1 }, { type: 'buy', player: 1, deed: 2 });
    expect(s.props[2].owner).toBe(1);
  });
  it('keeps jailed players out of auctions', () => {
    const s = run({ type: 'goToJail', player: 1 });
    expect(can(s, { type: 'auctionWin', player: 1, deed: 5, price: 20 })).toBe(false);
  });
});

describe('Event cards', () => {
  it('Grand Designs sets your property to 5', () => {
    const s = run({ type: 'buy', player: 0, deed: 8 }, { type: 'event', player: 0, card: 1, deed: 8 });
    expect(s.props[8].level).toBe(5);
  });

  it('requires your own property where the card says so', () => {
    const s = run({ type: 'buy', player: 1, deed: 8 });
    expect(can(s, { type: 'event', player: 0, card: 1, deed: 8 })).toBe(false);
  });

  it('Crime Down raises only owned properties in the set', () => {
    const s = run({ type: 'buy', player: 0, deed: 12 }, { type: 'buy', player: 1, deed: 13 }, { type: 'event', player: 0, card: 6, deed: 12 });
    expect(s.props[12].level).toBe(2);
    expect(s.props[13].level).toBe(2);
    expect(s.props[14]).toEqual({ owner: null, level: 1 });
  });

  it("'Tis the Season lowers the set but not below 1", () => {
    const s = run({ type: 'buy', player: 0, deed: 12 }, { type: 'raiseOwn', player: 0, deed: 12 }, { type: 'event', player: 0, card: 13, deed: 12 });
    expect(s.props[12].level).toBe(1);
  });

  it('What a Ride! raises every owned property on that side', () => {
    const s = run({ type: 'buy', player: 0, deed: 6 }, { type: 'buy', player: 1, deed: 11 }, { type: 'buy', player: 1, deed: 12 }, { type: 'event', player: 0, card: 9, deed: 6 });
    expect(s.props[6].level).toBe(2);
    expect(s.props[11].level).toBe(2);
    expect(s.props[12].level).toBe(1); // other side
  });

  it('House Party raises yours and lowers your neighbours, even your own', () => {
    let s = run({ type: 'buy', player: 0, deed: 5 }, { type: 'buy', player: 0, deed: 6 }, { type: 'buy', player: 1, deed: 4 });
    s = then(s, { type: 'raiseOwn', player: 0, deed: 6 }, { type: 'payRent', player: 0, deed: 4 });
    s = then(s, { type: 'event', player: 0, card: 5, deed: 5 });
    expect(s.props[5].level).toBe(2);
    expect(s.props[6].level).toBe(1);
    expect(s.props[4].level).toBe(1);
  });

  it('Demolished resets any owned property to 1', () => {
    let s = run({ type: 'buy', player: 1, deed: 20 });
    s = then(s, { type: 'raiseOwn', player: 1, deed: 20 }, { type: 'raiseOwn', player: 1, deed: 20 }, { type: 'event', player: 0, card: 15, deed: 20 });
    expect(s.props[20].level).toBe(1);
    expect(can(s, { type: 'event', player: 0, card: 15, deed: 19 })).toBe(false);
  });

  it('Love Is in the Air pays both players 200', () => {
    const s = run({ type: 'event', player: 0, card: 3, other: 2 });
    expect(s.players[0].cash).toBe(1700);
    expect(s.players[2].cash).toBe(1700);
    expect(s.players[1].cash).toBe(1500);
  });

  it('swap cards exchange owners, keep levels and give no bonus', () => {
    let s = run({ type: 'buy', player: 0, deed: 1 }, { type: 'buy', player: 1, deed: 2 });
    // Split brown set already got its +1 bonus.
    expect(s.props[1].level).toBe(2);
    s = then(s, { type: 'raiseOwn', player: 1, deed: 2 }, { type: 'buy', player: 0, deed: 3 });
    s = then(s, { type: 'event', player: 0, card: 18, deed: 3, other: 1, otherDeed: 2 });
    expect(s.props[2]).toEqual({ owner: 0, level: 3 });
    expect(s.props[3]).toEqual({ owner: 1, level: 1 });
    expect(s.props[1].level).toBe(2);
  });

  it('Pick Your Own sends another player to Jail', () => {
    const s = run({ type: 'event', player: 0, card: 7, other: 1 });
    expect(s.players[1].inJail).toBe(true);
    expect(can(s, { type: 'event', player: 0, card: 7, other: 0 })).toBe(false);
  });

  it('On the Run charges level 1 rent for the next two payments', () => {
    let s = run({ type: 'buy', player: 0, deed: 22 }, { type: 'raiseOwn', player: 0, deed: 22 }, { type: 'raiseOwn', player: 0, deed: 22 });
    s = then(s, { type: 'event', player: 1, card: 8 });
    s = then(s, { type: 'payRent', player: 1, deed: 22 });
    expect(s.players[1].cash).toBe(1200);
    s = then(s, { type: 'payRent', player: 2, deed: 22 });
    expect(s.players[2].cash).toBe(1200);
    s = then(s, { type: 'payRent', player: 1, deed: 22 });
    // Full level-5 rent (1600) is more than Ship has and Ship owns nothing: bankrupt.
    expect(s.over).toEqual({ bankrupt: 1 });
  });

  it('Highway Tax charges 50 per property', () => {
    const s = run({ type: 'buy', player: 0, deed: 1 }, { type: 'buy', player: 0, deed: 3 }, { type: 'event', player: 0, card: 22 });
    expect(s.players[0].cash).toBe(1500 - 60 - 100 - 100);
  });

  it('move cards change nothing by themselves', () => {
    const s = run({ type: 'event', player: 0, card: 2 });
    expect(s.players[0].cash).toBe(1500);
  });
});

describe('debt and bankruptcy', () => {
  // Ship owns Boardwalk at level 5 (1600 rent).
  const rich = () =>
    run(
      { type: 'buy', player: 1, deed: 22 },
      { type: 'event', player: 1, card: 1, deed: 22 },
      { type: 'buy', player: 0, deed: 1 },
      { type: 'buy', player: 0, deed: 20 },
    );

  it('opens a debt when rent exceeds cash and blocks other actions', () => {
    const s = then(rich(), { type: 'payRent', player: 0, deed: 22 });
    expect(s.players[0].cash).toBe(0);
    expect(s.debt).toMatchObject({ debtor: 0, creditor: 1, remaining: 1600 - 1120 });
    expect(can(s, { type: 'go', player: 2 })).toBe(false);
  });

  it('hands property to the creditor at its level and returns change', () => {
    let s = then(rich(), { type: 'payRent', player: 0, deed: 22 });
    s = then(s, { type: 'liquidate', deed: 1 }); // 60, still short 420
    expect(s.debt?.remaining).toBe(420);
    expect(s.props[1].owner).toBe(1);
    s = then(s, { type: 'liquidate', deed: 20 }); // 320, short 100 -> no properties left -> bankrupt
    expect(s.over).toEqual({ bankrupt: 0 });
    // Bank covers the unpaid 100 for the creditor.
    expect(s.players[1].cash).toBe(1500 - 400 + 1120 + 100);
  });

  it('gives change when a property covers more than the debt', () => {
    let s = run({ type: 'buy', player: 0, deed: 22 }, { type: 'buy', player: 0, deed: 1 }, { type: 'adjust', player: 0, amount: -1000 });
    expect(s.players[0].cash).toBe(40);
    s = then(s, { type: 'event', player: 0, card: 22 }); // owes 100, has 40
    expect(s.debt).toMatchObject({ creditor: 'bank', remaining: 60 });
    s = then(s, { type: 'liquidate', deed: 22 });
    expect(s.debt).toBeNull();
    expect(s.players[0].cash).toBe(340);
    expect(s.props[22]).toEqual({ owner: null, level: 1 });
  });

  it('goes straight to bankruptcy with no property', () => {
    let s = run({ type: 'adjust', player: 2, amount: -1450 });
    s = then(s, { type: 'goToJail', player: 2 }, { type: 'payJail', player: 2 });
    expect(s.over).toEqual({ bankrupt: 2 });
  });

  it('ranks by wealth and breaks ties on the most expensive property', () => {
    let s = run({ type: 'buy', player: 0, deed: 22 }, { type: 'buy', player: 1, deed: 18 }, { type: 'buy', player: 1, deed: 1 }, { type: 'buy', player: 1, deed: 2 });
    // Car: 1100 + 400 = 1500. Ship: 1080 + 420 = 1500. Tie -> Boardwalk wins.
    s = then(s, { type: 'adjust', player: 2, amount: -1400 });
    const order = standings(s).map((r) => r.player.name);
    expect(order[0]).toBe('Car');
    expect(order[1]).toBe('Ship');
  });
});

describe('positions', () => {
  it('starts everyone on GO', () => {
    expect(run().players.map((p) => p.position)).toEqual([0, 0, 0]);
  });
  it('marks Just Visiting and other spaces', () => {
    const s = run({ type: 'moveTo', player: 1, space: 9 });
    expect(s.players[1].position).toBe(9);
    expect(s.players[1].inJail).toBe(false);
    expect(s.log.at(-1)?.text).toBe('Ship is Just Visiting Jail.');
  });
  it('follows property actions, Jail and Gridlock', () => {
    let s = run({ type: 'buy', player: 0, deed: 22 });
    expect(s.players[0].position).toBe(35);
    s = then(s, { type: 'payRent', player: 1, deed: 22 }, { type: 'goToJail', player: 2 });
    expect(s.players[1].position).toBe(35);
    expect(s.players[2].position).toBe(9);
    s = then(s, { type: 'event', player: 0, card: 12, at: 2 });
    expect(s.players.map((p) => p.position)).toEqual([18, 18, 9]);
  });
  it('does not mark a jailed player as visiting', () => {
    const s = run({ type: 'goToJail', player: 0 });
    expect(can(s, { type: 'moveTo', player: 0, space: 9 })).toBe(false);
  });
  it('sets the Location space before the move and GO on landing', () => {
    let s = run({ type: 'locationFee', player: 0, at: 7 });
    expect(s.players[0].position).toBe(7);
    s = then(s, { type: 'go', player: 1, landed: true }, { type: 'go', player: 0 });
    expect(s.players[1].position).toBe(0);
    expect(s.players[0].position).toBe(7);
  });
});

describe('turns', () => {
  it('rotates turns', () => {
    const s = run({ type: 'endTurn' }, { type: 'endTurn' }, { type: 'endTurn' });
    expect(s.turn).toBe(0);
  });
});
