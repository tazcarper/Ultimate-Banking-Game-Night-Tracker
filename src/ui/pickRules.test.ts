import { describe, expect, it } from 'vitest';
import { DEED_SPACE, EVENT_CARDS } from '../data/game';
import { replay, type Action, type PlayerSetup } from '../engine/engine';
import { actionsFor, changes, outcome, picksProperty, result, targets, whyNot } from './pickRules';

const SETUP: PlayerSetup[] = ['Car', 'Ship', 'Jet'].map((name) => ({ name, token: name.toLowerCase(), color: 'red' }));
const buy = (player: number, deed: number, level = 1): Action[] => [
  { type: 'buy', player, deed },
  ...Array.from({ length: level - 1 }, (): Action => ({ type: 'raiseOwn', player, deed })),
];
// Car: 12 (level 3), 13 (level 1), 20 (level 5). Ship: 15 (level 2), 6 (level 1).
const s = replay(SETUP, [...buy(0, 12, 3), ...buy(0, 13), ...buy(0, 20, 5), ...buy(1, 15, 2), ...buy(1, 6)]);
const by = (p: Parameters<typeof targets>[1], tier: string) => [...targets(s, p)].filter(([, t]) => t === tier).map(([d]) => d);

const DEMOLISHED = 15;
const GRAND_DESIGNS = 1;
const HOUSE_PARTY = 5;
const RIDE = 9;
const BOOM_TOWN = 11;
const HAUNTED_HOUSE = 21;

describe('picking a property on the board', () => {
  it('sends 17 of the 23 cards to the board', () => {
    expect(EVENT_CARDS.filter((c) => picksProperty(c.effect))).toHaveLength(17);
  });
  it('reset cards offer every owned property, quietly when already at 1', () => {
    expect(by({ actor: 0, card: DEMOLISHED }, 'main')).toEqual([12, 15, 20]);
    expect(by({ actor: 0, card: DEMOLISHED }, 'quiet')).toEqual([6, 13]);
  });
  it('own-property cards offer only your own', () => {
    expect(by({ actor: 0, card: GRAND_DESIGNS }, 'main')).toEqual([12, 13]);
    expect(by({ actor: 0, card: GRAND_DESIGNS }, 'quiet')).toEqual([20]);
    expect(targets(s, { actor: 2, card: GRAND_DESIGNS }).size).toBe(0);
    expect(whyNot(s, { actor: 0, card: GRAND_DESIGNS }, 15)).toBe("Atlantic Avenue doesn't belong to Car.");
  });
  it('previews every property a card touches', () => {
    expect([...changes(s, { actor: 0, card: RIDE }, 12)]).toEqual([[12, [3, 4]], [13, [1, 2]], [15, [2, 3]]]);
    expect([...changes(s, { actor: 0, card: HOUSE_PARTY }, 13)]).toEqual([[12, [3, 2]], [13, [1, 2]]]);
  });
  it('move cards favour places where something happens', () => {
    const p = { actor: 0, card: BOOM_TOWN };
    expect(by(p, 'quiet')).toEqual([6, 15, 20]);
    expect(by(p, 'main')).toHaveLength(19);
    expect(actionsFor(s, p, 1).map((a) => a.type)).toEqual(['event', 'buy']);
    expect(actionsFor(s, p, 12).map((a) => a.type)).toEqual(['event', 'raiseOwn']);
    const there = result(s, p, 15);
    expect('next' in there && there.next.players[0].position).toBe(DEED_SPACE[15]);
    expect('next' in there && there.next.players[0].cash).toBe(s.players[0].cash);
  });
  it('the Location space moves without playing a card', () => {
    expect(actionsFor(s, { actor: 0 }, 1).map((a) => a.type)).toEqual(['buy']);
    expect(actionsFor(s, { actor: 0 }, 6).map((a) => a.type)).toEqual(['moveTo']);
  });
  it('reports a purchase the player cannot afford', () => {
    const poor = replay(SETUP, [{ type: 'adjust', player: 0, amount: -1450 }]);
    expect(result(poor, { actor: 0, card: BOOM_TOWN }, 22)).toHaveProperty('error');
    expect(targets(poor, { actor: 0, card: BOOM_TOWN }).get(22)).toBe('main');
  });
  it('swaps pick theirs, then yours', () => {
    const p = { actor: 0, card: HAUNTED_HOUSE };
    expect(by(p, 'main')).toEqual([6, 15]);
    expect(by({ ...p, first: 6 }, 'main')).toEqual([12, 13, 20]);
    const r = result(s, { ...p, first: 6 }, 12);
    expect('next' in r && [r.next.props[6].owner, r.next.props[12].owner]).toEqual([0, 1]);
    expect(outcome(s, { ...p, first: 6 }, 12)).toBe('Car gives Kentucky Avenue and takes St. Charles Place.');
    expect(targets(s, { actor: 2, card: HAUNTED_HOUSE }).size).toBe(0);
  });
});
