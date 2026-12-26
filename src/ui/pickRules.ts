import { DEED_BY_ID, DEED_SPACE, DEEDS, EVENT_BY_ID, type EventEffect } from '../data/game';
import { apply, GameError, type Action, type GameState } from '../engine/engine';

/**
 * Picking a property on the board: which tiles an Event card (or the Location space) can use,
 * and what would happen on each. House changes come from running the engine on a copy,
 * so a preview always matches the real result.
 */
export interface Pick {
  actor: number;
  /** The Event card being played. Left out for the Location space, whose fee is already paid. */
  card?: number;
  /** Event space the player is on, if they tapped it. */
  at?: number;
  /** Swap cards pick twice: theirs first, then yours. */
  first?: number;
}

export type Tier =
  /** Something happens here. */
  | 'main'
  /** Allowed, but nothing would change. */
  | 'quiet';

const PLAYER_OR_NOBODY: EventEffect[] = ['bothCollect200', 'sendToJail', 'gridlock', 'onTheRun', 'highwayTax'];
/** True for cards that are played on a property, so they are picked on the board. */
export const picksProperty = (effect: EventEffect) => !PLAYER_OR_NOBODY.includes(effect);

const effectOf = (p: Pick): EventEffect => (p.card === undefined ? 'moveAnywhere' : EVENT_BY_ID[p.card].effect);
export const isMove = (p: Pick) => effectOf(p) === 'moveAnywhere';
export const isSwap = (p: Pick) => effectOf(p) === 'swap';

/** The actions that picking this property comes down to, in order. */
export function actionsFor(state: GameState, p: Pick, deed: number): Action[] {
  const { owner, level } = state.props[deed];
  if (isMove(p)) {
    const played: Action[] = p.card === undefined ? [] : [{ type: 'event', player: p.actor, card: p.card, at: p.at }];
    if (owner === null) return [...played, { type: 'buy', player: p.actor, deed }];
    if (owner === p.actor && level < 5) return [...played, { type: 'raiseOwn', player: p.actor, deed }];
    return [...played, { type: 'moveTo', player: p.actor, space: DEED_SPACE[deed] }];
  }
  const event = { type: 'event' as const, player: p.actor, card: p.card!, at: p.at, deed };
  if (!isSwap(p)) return [event];
  return p.first === undefined ? [] : [{ ...event, otherDeed: p.first, other: state.props[p.first].owner ?? undefined }];
}

/** The state after picking `deed`, or the reason it can't be done. */
export function result(state: GameState, p: Pick, deed: number): { next: GameState } | { error: string } {
  try {
    return { next: actionsFor(state, p, deed).reduce(apply, state) };
  } catch (e) {
    if (e instanceof GameError) return { error: e.message };
    throw e;
  }
}

/** House counts that would change, as [from, to] per property. */
export function changes(state: GameState, p: Pick, deed: number): Map<number, [number, number]> {
  const out = new Map<number, [number, number]>();
  const r = result(state, p, deed);
  if ('error' in r) return out;
  for (const { id } of DEEDS) {
    const from = state.props[id].level;
    const to = r.next.props[id].level;
    if (from !== to) out.set(id, [from, to]);
  }
  return out;
}

/** Every property that can be picked now. Properties left out can't be. */
export function targets(state: GameState, p: Pick): Map<number, Tier> {
  const out = new Map<number, Tier>();
  for (const { id } of DEEDS) {
    const { owner, level } = state.props[id];
    const mine = owner === p.actor;
    if (isMove(p)) {
      out.set(id, owner === null || (mine && level < 5) ? 'main' : 'quiet');
    } else if (owner === null) {
      continue;
    } else if (isSwap(p)) {
      if (p.first === undefined ? !mine : mine) out.set(id, 'main');
    } else if (mine || effectOf(p) === 'anyResetToOne') {
      out.set(id, changes(state, p, id).size ? 'main' : 'quiet');
    }
  }
  // A swap needs a property on both sides.
  if (isSwap(p) && p.first === undefined && !DEEDS.some((d) => state.props[d.id].owner === p.actor)) out.clear();
  return out;
}

export function prompt(p: Pick): string {
  if (isMove(p)) return 'Tap where to move';
  if (isSwap(p)) return p.first === undefined ? '1 of 2: tap the one you want' : '2 of 2: tap the one you give';
  return effectOf(p) === 'anyResetToOne' ? 'Tap a property to knock down' : 'Tap one of your properties';
}

/** Why a dimmed property can't be picked. */
export function whyNot(state: GameState, p: Pick, deed: number): string {
  const { name } = DEED_BY_ID[deed];
  const { owner } = state.props[deed];
  if (owner === null) return `Nobody owns ${name} yet.`;
  const who = state.players[p.actor].name;
  return owner === p.actor ? `${name} already belongs to ${who}.` : `${name} doesn't belong to ${who}.`;
}

const houses = (n: number) => `${n} ${n === 1 ? 'house' : 'houses'}`;

/** One line saying what picking this property does. */
export function outcome(state: GameState, p: Pick, deed: number): string {
  const d = DEED_BY_ID[deed];
  const { owner, level } = state.props[deed];
  const who = state.players[p.actor].name;
  if (isSwap(p)) {
    const theirs = p.first === undefined ? '' : DEED_BY_ID[p.first].name;
    return `${who} gives ${d.name} and takes ${theirs}.`;
  }
  if (isMove(p)) {
    if (owner === null) return `${d.name} is for sale at M${d.price}.`;
    if (owner !== p.actor) return `${d.name} belongs to ${state.players[owner].name}. ${who} moves there and nothing else happens.`;
  }
  const list = [...changes(state, p, deed)];
  if (!list.length) return `${d.name} is already at ${houses(level)}. Nothing changes.`;
  if (list.length === 1) return `${DEED_BY_ID[list[0][0]].name} goes from ${list[0][1][0]} to ${houses(list[0][1][1])}.`;
  return `House counts: ${list.map(([id, [, to]]) => `${DEED_BY_ID[id].name} to ${to}`).join(', ')}.`;
}
