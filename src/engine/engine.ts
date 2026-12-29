import {
  AUCTION_STEP,
  COLOR_NAME,
  DEED_BY_ID,
  DEED_SIDE,
  DEED_SPACE,
  DEEDS,
  FREE_PARKING_SPACE,
  GO_SPACE,
  JAIL_SPACE,
  BOARD,
  spaceName,
  EVENT_BY_ID,
  GO_SALARY,
  HIGHWAY_TAX_PER_PROPERTY,
  JAIL_FEE,
  LOCATION_FEE,
  MAX_LEVEL,
  SET_MEMBERS,
  SIDE_NAME,
  START_CASH,
  deedsOnSide,
  neighbours,
  type ColorSet,
} from '../data/game';

// ---------------------------------------------------------------------------
// Types

export type PlayerId = number;
export type Creditor = PlayerId | 'bank';

export interface PlayerSetup {
  name: string;
  token: string;
  color: string;
}

export interface Player extends PlayerSetup {
  id: PlayerId;
  cash: number;
  /** Board space the token is on (0 = GO), as told to the app. */
  position: number;
  inJail: boolean;
  bankrupt: boolean;
}

export interface PropState {
  owner: PlayerId | null;
  level: number;
}

export interface Debt {
  debtor: PlayerId;
  creditor: Creditor;
  remaining: number;
  reason: string;
}

/** Visual/audio feedback produced by the most recent action. */
export type Fx =
  | { kind: 'transfer'; from: Creditor; to: Creditor; amount: number }
  | { kind: 'level'; deed: number; from: number; to: number }
  | { kind: 'built'; deed: number }
  | { kind: 'fanfare'; text: string }
  | { kind: 'jail'; player: PlayerId }
  | { kind: 'bankrupt'; player: PlayerId };

export interface LogEntry {
  text: string;
  /** Instruction for the physical board, e.g. "Move the house on Boardwalk to level 3". */
  boardHint?: string;
}

export interface GameState {
  players: Player[];
  props: Record<number, PropState>;
  bonusDone: Partial<Record<ColorSet, boolean>>;
  /** Rent payments left that are charged at level 1 (On the Run). */
  onTheRun: number;
  turn: PlayerId;
  debt: Debt | null;
  over: { bankrupt: PlayerId } | null;
  log: LogEntry[];
  /** Feedback from the last action only. */
  fx: Fx[];
}

export type Action =
  | { type: 'buy'; player: PlayerId; deed: number }
  | { type: 'auctionWin'; player: PlayerId; deed: number; price: number }
  | { type: 'payRent'; player: PlayerId; deed: number }
  | { type: 'raiseOwn'; player: PlayerId; deed: number }
  | { type: 'go'; player: PlayerId; landed?: boolean }
  | { type: 'locationFee'; player: PlayerId; at?: number }
  | { type: 'moveTo'; player: PlayerId; space: number }
  | { type: 'goToJail'; player: PlayerId }
  | { type: 'payJail'; player: PlayerId }
  | { type: 'leaveJailFree'; player: PlayerId }
  | { type: 'event'; player: PlayerId; card: number; deed?: number; other?: PlayerId; otherDeed?: number; at?: number }
  | { type: 'liquidate'; deed: number }
  | { type: 'adjust'; player: PlayerId; amount: number }
  | { type: 'endTurn' }
  | { type: 'setTurn'; player: PlayerId };

export class GameError extends Error {}

// ---------------------------------------------------------------------------
// Setup & replay

export function initialState(setup: PlayerSetup[]): GameState {
  if (setup.length < 2 || setup.length > 4) throw new GameError('2 to 4 players are needed.');
  const props: Record<number, PropState> = {};
  for (const d of DEEDS) props[d.id] = { owner: null, level: 1 };
  return {
    players: setup.map((p, id) => ({ ...p, id, cash: START_CASH, position: GO_SPACE, inJail: false, bankrupt: false })),
    props,
    bonusDone: {},
    onTheRun: 0,
    turn: 0,
    debt: null,
    over: null,
    log: [{ text: `New game. Everyone starts with ${START_CASH}.` }],
    fx: [],
  };
}

export function replay(setup: PlayerSetup[], actions: Action[]): GameState {
  return actions.reduce(apply, initialState(setup));
}

/**
 * Why a jailed player may not do this yet, or null. Nobody lands anywhere before leaving Jail.
 * Checked before a new action is taken, not in `apply`: games saved before this rule must still replay.
 */
export function jailBlock(state: GameState, action: Action): string | null {
  const lands =
    ['buy', 'payRent', 'raiseOwn', 'locationFee', 'moveTo', 'event'].includes(action.type) || (action.type === 'go' && !!action.landed);
  if (!lands || !('player' in action)) return null;
  const p = state.players[action.player];
  return p?.inJail && !p.bankrupt ? `${p.name} is in Jail. Leave Jail first.` : null;
}

/** True when the action is legal in this state. */
export function can(state: GameState, action: Action): boolean {
  if (jailBlock(state, action)) return false;
  try {
    apply(state, action);
    return true;
  } catch (e) {
    if (e instanceof GameError) return false;
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Selectors

export const propertyValue = (s: GameState, p: PlayerId) =>
  DEEDS.filter((d) => s.props[d.id].owner === p).reduce((sum, d) => sum + d.price, 0);

export const netWorth = (s: GameState, p: PlayerId) => s.players[p].cash + propertyValue(s, p);

export const ownedBy = (s: GameState, p: PlayerId) => DEEDS.filter((d) => s.props[d.id].owner === p).map((d) => d.id);

export const rentFor = (s: GameState, deed: number) => DEED_BY_ID[deed].rents[s.props[deed].level - 1];

/** Final (or current) standings: wealth, then most expensive single property breaks ties. */
export function standings(s: GameState) {
  return s.players
    .map((p) => {
      const owned = ownedBy(s, p.id);
      return {
        player: p,
        cash: p.cash,
        property: propertyValue(s, p.id),
        total: netWorth(s, p.id),
        topProperty: Math.max(0, ...owned.map((d) => DEED_BY_ID[d].price)),
      };
    })
    .sort((a, b) => {
      if (a.player.bankrupt !== b.player.bankrupt) return a.player.bankrupt ? 1 : -1;
      return b.total - a.total || b.topProperty - a.topProperty;
    });
}

// ---------------------------------------------------------------------------
// Reducer

export function apply(prev: GameState, action: Action): GameState {
  if (prev.over) throw new GameError('The game is over.');
  // Work on a copy so the previous state stays untouched.
  const s: GameState = {
    ...prev,
    players: prev.players.map((p) => ({ ...p })),
    props: Object.fromEntries(Object.entries(prev.props).map(([k, v]) => [k, { ...v }])),
    bonusDone: { ...prev.bonusDone },
    debt: prev.debt ? { ...prev.debt } : null,
    log: [...prev.log],
    fx: [],
  };

  if (s.debt && action.type !== 'liquidate') {
    throw new GameError(`${name(s, s.debt.debtor)} must settle a debt first.`);
  }

  switch (action.type) {
    case 'buy': {
      const deed = DEED_BY_ID[action.deed];
      requireActive(s, action.player);
      requireUnowned(s, action.deed);
      if (s.players[action.player].cash < deed.price) throw new GameError('Not enough money to buy.');
      s.players[action.player].position = DEED_SPACE[action.deed];
      pay(s, action.player, 'bank', deed.price, `bought ${deed.name}`);
      acquire(s, action.player, action.deed, `${name(s, action.player)} bought ${deed.name} for ${deed.price}.`);
      break;
    }
    case 'auctionWin': {
      const deed = DEED_BY_ID[action.deed];
      requireActive(s, action.player);
      requireUnowned(s, action.deed);
      if (s.players[action.player].inJail) throw new GameError('Players in Jail cannot bid.');
      if (action.price < AUCTION_STEP || action.price % AUCTION_STEP !== 0) throw new GameError('Invalid bid.');
      if (s.players[action.player].cash < action.price) throw new GameError('Bid is more than their cash.');
      pay(s, action.player, 'bank', action.price, `won ${deed.name} at auction`);
      acquire(s, action.player, action.deed, `${name(s, action.player)} won ${deed.name} at auction for ${action.price}.`);
      break;
    }
    case 'payRent': {
      const deed = DEED_BY_ID[action.deed];
      const prop = s.props[action.deed];
      requireActive(s, action.player);
      if (prop.owner === null) throw new GameError('Nobody owns this property.');
      if (prop.owner === action.player) throw new GameError('You own this property.');
      s.players[action.player].position = DEED_SPACE[action.deed];
      const owner = prop.owner;
      if (s.players[owner].inJail) {
        s.log.push({ text: `${name(s, owner)} is in Jail, so ${name(s, action.player)} pays no rent on ${deed.name}.` });
        break;
      }
      const onTheRun = s.onTheRun > 0;
      const amount = onTheRun ? deed.rents[0] : deed.rents[prop.level - 1];
      if (onTheRun) s.onTheRun -= 1;
      const before = prop.level;
      changeLevel(s, action.deed, +1);
      s.log.push({
        text:
          `${name(s, action.player)} paid ${amount} rent to ${name(s, owner)} on ${deed.name}` +
          (onTheRun ? ' (On the Run: level 1 rent)' : '') +
          (prop.level !== before ? `. Rent is now level ${prop.level}.` : '. Rent is at the maximum level.'),
        boardHint: hint(s, action.deed, before),
      });
      charge(s, action.player, owner, amount, `rent on ${deed.name}`);
      break;
    }
    case 'raiseOwn': {
      const deed = DEED_BY_ID[action.deed];
      requireActive(s, action.player);
      if (s.props[action.deed].owner !== action.player) throw new GameError('You do not own this property.');
      const before = s.props[action.deed].level;
      if (before >= MAX_LEVEL) throw new GameError('Rent is already at level 5.');
      s.players[action.player].position = DEED_SPACE[action.deed];
      changeLevel(s, action.deed, +1);
      s.log.push({
        text: `${name(s, action.player)} raised the rent on ${deed.name} to level ${s.props[action.deed].level}.`,
        boardHint: hint(s, action.deed, before),
      });
      break;
    }
    case 'go': {
      requireActive(s, action.player);
      s.players[action.player].cash += GO_SALARY;
      if (action.landed) s.players[action.player].position = GO_SPACE;
      s.fx.push({ kind: 'transfer', from: 'bank', to: action.player, amount: GO_SALARY });
      s.log.push({ text: `${name(s, action.player)} ${action.landed ? 'landed on GO and collected' : 'collected'} ${GO_SALARY} salary.` });
      break;
    }
    case 'locationFee': {
      requireActive(s, action.player);
      if (s.players[action.player].cash < LOCATION_FEE) throw new GameError('Not enough money for the Location fee.');
      if (action.at !== undefined) setPosition(s, action.player, action.at);
      pay(s, action.player, 'bank', LOCATION_FEE, 'Location fee');
      s.log.push({ text: `${name(s, action.player)} paid ${LOCATION_FEE} to move to any property. No GO salary on the way.` });
      break;
    }
    case 'moveTo': {
      requireActive(s, action.player);
      if (s.players[action.player].inJail) throw new GameError(`${name(s, action.player)} is in Jail. Get out first.`);
      setPosition(s, action.player, action.space);
      s.log.push({
        text: BOARD[action.space].kind === 'jail' ? `${name(s, action.player)} is Just Visiting Jail.` : `${name(s, action.player)} is on ${spaceName(action.space)}.`,
      });
      break;
    }
    case 'goToJail': {
      requireActive(s, action.player);
      if (s.players[action.player].inJail) throw new GameError('Already in Jail.');
      s.players[action.player].inJail = true;
      s.players[action.player].position = JAIL_SPACE;
      s.fx.push({ kind: 'jail', player: action.player });
      s.log.push({ text: `${name(s, action.player)} went to Jail. No GO salary.` });
      break;
    }
    case 'payJail': {
      requireActive(s, action.player);
      if (!s.players[action.player].inJail) throw new GameError('Not in Jail.');
      s.players[action.player].inJail = false;
      s.log.push({ text: `${name(s, action.player)} paid ${JAIL_FEE} to get out of Jail.` });
      charge(s, action.player, 'bank', JAIL_FEE, 'Jail fee');
      break;
    }
    case 'leaveJailFree': {
      requireActive(s, action.player);
      if (!s.players[action.player].inJail) throw new GameError('Not in Jail.');
      s.players[action.player].inJail = false;
      s.log.push({ text: `${name(s, action.player)} rolled a double and left Jail.` });
      break;
    }
    case 'event':
      applyEvent(s, action);
      break;
    case 'liquidate':
      liquidate(s, action.deed);
      break;
    case 'adjust': {
      requireActive(s, action.player);
      if (!Number.isFinite(action.amount) || action.amount === 0) throw new GameError('Enter an amount.');
      if (s.players[action.player].cash + action.amount < 0) throw new GameError('Balance cannot go below 0.');
      s.players[action.player].cash += action.amount;
      s.fx.push(
        action.amount > 0
          ? { kind: 'transfer', from: 'bank', to: action.player, amount: action.amount }
          : { kind: 'transfer', from: action.player, to: 'bank', amount: -action.amount },
      );
      s.log.push({
        text: `Manual adjustment: ${name(s, action.player)} ${action.amount > 0 ? '+' : '−'}${Math.abs(action.amount)}.`,
      });
      break;
    }
    case 'endTurn': {
      const n = s.players.length;
      let next = s.turn;
      do next = (next + 1) % n;
      while (s.players[next].bankrupt && next !== s.turn);
      s.turn = next;
      s.log.push({ text: `${name(s, next)}'s turn.` });
      break;
    }
    case 'setTurn':
      requireActive(s, action.player);
      s.turn = action.player;
      s.log.push({ text: `${name(s, action.player)}'s turn.` });
      break;
  }
  return s;
}

// ---------------------------------------------------------------------------
// Event cards

function applyEvent(s: GameState, a: Extract<Action, { type: 'event' }>) {
  const card = EVENT_BY_ID[a.card];
  if (!card) throw new GameError('Unknown Event card.');
  requireActive(s, a.player);
  if (a.at !== undefined) setPosition(s, a.player, a.at);
  const who = name(s, a.player);
  const title = `“${card.title}”`;

  const ownDeed = () => {
    if (a.deed === undefined || s.props[a.deed]?.owner !== a.player) throw new GameError('Pick one of your own properties.');
    return a.deed;
  };
  const otherPlayer = () => {
    if (a.other === undefined || a.other === a.player || !s.players[a.other] || s.players[a.other].bankrupt) {
      throw new GameError('Pick another player.');
    }
    return a.other;
  };
  const shift = (deeds: number[], delta: number) => {
    const hints: string[] = [];
    for (const d of deeds) {
      if (s.props[d].owner === null) continue;
      const before = s.props[d].level;
      changeLevel(s, d, delta);
      if (s.props[d].level !== before) hints.push(`${DEED_BY_ID[d].name} → ${s.props[d].level}`);
    }
    return hints.length ? `Move houses: ${hints.join(', ')}` : 'No rent levels changed.';
  };

  switch (card.effect) {
    case 'ownToFive': {
      const d = ownDeed();
      const before = s.props[d].level;
      changeLevel(s, d, MAX_LEVEL - before);
      s.log.push({ text: `${who} played ${title}: ${DEED_BY_ID[d].name} jumps to level 5.`, boardHint: hint(s, d, before) });
      break;
    }
    case 'ownSetUp':
    case 'ownSetDown': {
      const d = ownDeed();
      const color = DEED_BY_ID[d].color;
      const delta = card.effect === 'ownSetUp' ? 1 : -1;
      const boardHint = shift(SET_MEMBERS[color], delta);
      s.log.push({ text: `${who} played ${title}: ${COLOR_NAME[color]} set rent ${delta > 0 ? '+1' : '−1'}.`, boardHint });
      break;
    }
    case 'ownSideUp':
    case 'ownSideDown': {
      const d = ownDeed();
      const side = DEED_SIDE[d];
      const delta = card.effect === 'ownSideUp' ? 1 : -1;
      const boardHint = shift(deedsOnSide(side), delta);
      s.log.push({ text: `${who} played ${title}: rent ${delta > 0 ? '+1' : '−1'} on the ${SIDE_NAME[side]} side.`, boardHint });
      break;
    }
    case 'ownUpNeighboursDown': {
      const d = ownDeed();
      const up = shift([d], 1);
      const down = shift(neighbours(d), -1);
      s.log.push({
        text: `${who} played ${title}: ${DEED_BY_ID[d].name} +1, neighbours −1.`,
        boardHint: [up, down].filter((h) => h !== 'No rent levels changed.').join('; ') || 'No rent levels changed.',
      });
      break;
    }
    case 'anyResetToOne': {
      if (a.deed === undefined || s.props[a.deed]?.owner == null) throw new GameError('Pick an owned property.');
      const before = s.props[a.deed].level;
      changeLevel(s, a.deed, 1 - before);
      s.log.push({ text: `${who} played ${title}: ${DEED_BY_ID[a.deed].name} resets to level 1.`, boardHint: hint(s, a.deed, before) });
      break;
    }
    case 'moveAnywhere':
      s.log.push({ text: `${who} played ${title} and moves to any property. No rent, no GO salary.` });
      break;
    case 'bothCollect200': {
      const o = otherPlayer();
      for (const p of [a.player, o]) {
        s.players[p].cash += 200;
        s.fx.push({ kind: 'transfer', from: 'bank', to: p, amount: 200 });
      }
      s.log.push({ text: `${who} played ${title}: ${who} and ${name(s, o)} each collect 200.` });
      break;
    }
    case 'swap': {
      const o = otherPlayer();
      const mine = ownDeed();
      if (a.otherDeed === undefined || s.props[a.otherDeed]?.owner !== o) throw new GameError(`Pick one of ${name(s, o)}'s properties.`);
      s.props[mine].owner = o;
      s.props[a.otherDeed].owner = a.player;
      s.log.push({
        text: `${who} played ${title}: swapped ${DEED_BY_ID[mine].name} for ${name(s, o)}'s ${DEED_BY_ID[a.otherDeed].name}.`,
        boardHint: 'Exchange the Title Deed cards. Houses stay where they are.',
      });
      break;
    }
    case 'sendToJail': {
      const o = otherPlayer();
      if (s.players[o].inJail) throw new GameError(`${name(s, o)} is already in Jail.`);
      s.players[o].inJail = true;
      s.players[o].position = JAIL_SPACE;
      s.fx.push({ kind: 'jail', player: o });
      s.log.push({ text: `${who} played ${title}: ${name(s, o)} goes to Jail.` });
      break;
    }
    case 'gridlock':
      for (const p of s.players) if (!p.inJail && !p.bankrupt) p.position = FREE_PARKING_SPACE;
      s.log.push({ text: `${who} played ${title}: everyone not in Jail moves to Free Parking. Do not pass GO.` });
      break;
    case 'onTheRun':
      s.onTheRun = 2;
      s.log.push({ text: `${who} played ${title}: the next two rent payments are at level 1.` });
      break;
    case 'highwayTax': {
      const count = ownedBy(s, a.player).length;
      const amount = count * HIGHWAY_TAX_PER_PROPERTY;
      s.log.push({ text: `${who} played ${title}: pays ${amount} (${count} × ${HIGHWAY_TAX_PER_PROPERTY}).` });
      if (amount > 0) charge(s, a.player, 'bank', amount, 'Highway Tax');
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Money helpers

/** Straight payment; caller has already checked the player can afford it. */
function pay(s: GameState, from: PlayerId, to: Creditor, amount: number, _why: string) {
  s.players[from].cash -= amount;
  if (to !== 'bank') s.players[to].cash += amount;
  s.fx.push({ kind: 'transfer', from, to, amount });
}

/** Payment that may run into debt: pays what cash covers, then opens a debt to settle with property. */
function charge(s: GameState, from: PlayerId, to: Creditor, amount: number, reason: string) {
  const cash = s.players[from].cash;
  if (cash >= amount) {
    pay(s, from, to, amount, reason);
    return;
  }
  if (cash > 0) pay(s, from, to, cash, reason);
  s.debt = { debtor: from, creditor: to, remaining: amount - cash, reason };
  s.log.push({ text: `${name(s, from)} is ${amount - cash} short and must hand over property.` });
  if (ownedBy(s, from).length === 0) bankrupt(s);
}

function liquidate(s: GameState, deedId: number) {
  const debt = s.debt;
  if (!debt) throw new GameError('There is no debt to settle.');
  const prop = s.props[deedId];
  if (!prop || prop.owner !== debt.debtor) throw new GameError('Pick one of the debtor’s properties.');
  const deed = DEED_BY_ID[deedId];
  const debtor = name(s, debt.debtor);
  if (debt.creditor === 'bank') {
    prop.owner = null;
    prop.level = 1;
    s.log.push({
      text: `${debtor} returned ${deed.name} (${deed.price}) to the Bank.`,
      boardHint: `Remove the house from ${deed.name} and return the Title Deed.`,
    });
  } else {
    prop.owner = debt.creditor;
    s.log.push({
      text: `${debtor} handed ${deed.name} (${deed.price}) to ${name(s, debt.creditor)}.`,
      boardHint: `Give the ${deed.name} Title Deed to ${name(s, debt.creditor)}. The house stays at level ${prop.level}.`,
    });
  }
  const change = deed.price - debt.remaining;
  if (change >= 0) {
    if (change > 0) {
      s.players[debt.debtor].cash += change;
      s.fx.push({ kind: 'transfer', from: 'bank', to: debt.debtor, amount: change });
      s.log.push({ text: `Debt settled. ${debtor} gets ${change} change.` });
    } else {
      s.log.push({ text: 'Debt settled.' });
    }
    s.debt = null;
    return;
  }
  debt.remaining = -change;
  if (ownedBy(s, debt.debtor).length === 0) bankrupt(s);
}

function bankrupt(s: GameState) {
  const debt = s.debt!;
  s.players[debt.debtor].bankrupt = true;
  if (debt.creditor !== 'bank') {
    // The Bank makes up whatever the bankrupt player could not pay.
    s.players[debt.creditor].cash += debt.remaining;
    s.fx.push({ kind: 'transfer', from: 'bank', to: debt.creditor, amount: debt.remaining });
  }
  s.fx.push({ kind: 'bankrupt', player: debt.debtor });
  s.log.push({ text: `${name(s, debt.debtor)} is bankrupt. Game over!` });
  s.debt = null;
  s.over = { bankrupt: debt.debtor };
}

// ---------------------------------------------------------------------------
// Property helpers

function acquire(s: GameState, player: PlayerId, deedId: number, text: string) {
  const deed = DEED_BY_ID[deedId];
  s.props[deedId] = { owner: player, level: 1 };
  s.fx.push({ kind: 'built', deed: deedId });
  s.log.push({ text, boardHint: `Put a house on level 1 of ${deed.name}.` });
  // Colour-set bonus: only the first time every property in the set is owned.
  const members = SET_MEMBERS[deed.color];
  if (!s.bonusDone[deed.color] && members.every((d) => s.props[d].owner !== null)) {
    s.bonusDone[deed.color] = true;
    const owners = new Set(members.map((d) => s.props[d].owner));
    const jump = owners.size === 1 ? 2 : 1;
    const hints: string[] = [];
    for (const d of members) {
      changeLevel(s, d, jump);
      hints.push(`${DEED_BY_ID[d].name} → ${s.props[d].level}`);
    }
    const msg = `${COLOR_NAME[deed.color]} set complete! Rent +${jump} on every ${COLOR_NAME[deed.color].toLowerCase()} property.`;
    s.fx.push({ kind: 'fanfare', text: msg });
    s.log.push({ text: msg, boardHint: `Move houses: ${hints.join(', ')}` });
  }
}

function changeLevel(s: GameState, deed: number, delta: number) {
  const prop = s.props[deed];
  const from = prop.level;
  prop.level = Math.min(MAX_LEVEL, Math.max(1, from + delta));
  if (prop.level !== from) s.fx.push({ kind: 'level', deed, from, to: prop.level });
}

function hint(s: GameState, deed: number, before: number) {
  const now = s.props[deed].level;
  return now === before ? undefined : `Move the house on ${DEED_BY_ID[deed].name} to level ${now}.`;
}

function requireUnowned(s: GameState, deed: number) {
  if (!s.props[deed]) throw new GameError('Unknown property.');
  if (s.props[deed].owner !== null) throw new GameError('This property is already owned.');
}

function requireActive(s: GameState, p: PlayerId) {
  if (!s.players[p] || s.players[p].bankrupt) throw new GameError('Unknown player.');
}

const name = (s: GameState, p: PlayerId) => s.players[p].name;

function setPosition(s: GameState, p: PlayerId, space: number) {
  if (!Number.isInteger(space) || !BOARD[space]) throw new GameError('Unknown space.');
  s.players[p].position = space;
}
