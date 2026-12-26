import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BOARD, DEED_BY_ID, DEED_SPACE, EVENT_BY_ID } from '../data/game';
import type { Action, GameState } from '../engine/engine';
import { EFFECT_ICON } from './EventSheet';
import { changes, isMove, isSwap, outcome, prompt, result, targets, whyNot, actionsFor, type Pick } from './pickRules';
import { money } from './common';
import { play } from './sound';
import { TokenSprite } from './TokenSprite';

/** How the board should draw itself while a property is being picked. */
export interface BoardPicking {
  focused: boolean;
  /** Extra classes for a property's tile and its house count. */
  mark: (deed: number) => string;
  /** Stands in for the house count when picking the tile in focus would change it. */
  badge: (deed: number) => ReactNode | undefined;
  onHover: (deed: number | null) => void;
}

/**
 * Picking a property on the board, for Event cards and the Location space. The properties that
 * can be picked slide in towards the middle of the board; tapping one previews the result, and
 * the panel in the middle asks to confirm it.
 */
export function usePicking({
  state,
  pick,
  setPick,
  dispatch,
  onAuction,
}: {
  state: GameState;
  pick: Pick | null;
  setPick: (p: Pick | null) => void;
  dispatch: (a: Action) => boolean;
  onAuction: (deed: number) => void;
}): { board?: BoardPicking; panel: ReactNode; tap: (space: number) => void } {
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [refusal, setRefusal] = useState<{ text: string; n: number } | null>(null);

  // Any new pick, including the second half of a swap, starts clean.
  useEffect(() => {
    setSelected(null);
    setHover(null);
    setRefusal(null);
  }, [pick]);
  useEffect(() => {
    if (!pick) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPick(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pick, setPick]);

  const open = useMemo(() => (pick ? targets(state, pick) : new Map<number, never>()), [state, pick]);
  // Another device can change the game mid-pick, so only trust a tile that still qualifies.
  const sel = selected !== null && open.has(selected) ? selected : null;
  const focus = sel ?? (hover !== null && open.has(hover) ? hover : null);
  const diff = useMemo(() => (pick && focus !== null ? changes(state, pick, focus) : new Map<number, [number, number]>()), [state, pick, focus]);

  if (!pick) return { panel: null, tap: () => {} };

  const tap = (space: number) => {
    const s = BOARD[space];
    if (s.kind !== 'property' || !open.has(s.deed)) {
      play('error');
      setRefusal((r) => ({ text: s.kind === 'property' ? whyNot(state, pick, s.deed) : 'Pick a property.', n: (r?.n ?? 0) + 1 }));
      return;
    }
    play('tap');
    setRefusal(null);
    if (isSwap(pick) && pick.first === undefined) setPick({ ...pick, first: s.deed });
    else setSelected(s.deed);
  };

  const board: BoardPicking = {
    focused: focus !== null,
    mark: (d) => {
      const held = d === pick.first;
      return [`t-${held ? 'main' : (open.get(d) ?? 'off')}`, d === focus || held ? 'sel' : '', diff.has(d) || held ? 'hit' : ''].join(' ');
    },
    badge: (d) => {
      const c = diff.get(d);
      return (
        c && (
          <span key={focus} className={`cell-houses change ${c[1] > c[0] ? 'up' : 'down'}`} data-houses={DEED_SPACE[d]}>
            {c[0]}→{c[1]}
          </span>
        )
      );
    },
    onHover: setHover,
  };

  const card = pick.card === undefined ? null : EVENT_BY_ID[pick.card];
  const actor = state.players[pick.actor];
  const live = state.players.filter((p) => !p.bankrupt);
  const choices = [...open.values()].filter((t) => t === 'main').length;

  const confirm = () => {
    if (sel === null) return;
    if (actionsFor(state, pick, sel).every((a) => dispatch(a))) setPick(null);
  };
  const auction = (deed: number) => {
    const arrive: Action = { type: 'moveTo', player: pick.actor, space: DEED_SPACE[deed] };
    const played = card ? dispatch({ type: 'event', player: pick.actor, card: card.id, at: pick.at }) : true;
    if (!played || !dispatch(arrive)) return;
    setPick(null);
    onAuction(deed);
  };

  let body: ReactNode;
  if (sel !== null) {
    const forSale = isMove(pick) && state.props[sel].owner === null;
    const r = result(state, pick, sel);
    const error = 'error' in r ? r.error : null;
    const label = forSale ? `Buy for ${money(DEED_BY_ID[sel].price)}` : isSwap(pick) ? 'Swap them' : isMove(pick) ? (diff.size ? 'Move and raise rent' : 'Move here') : 'Play card';
    body = (
      <>
        <p>{outcome(state, pick, sel)}</p>
        {error && <p className="pick-ask no">{error}</p>}
        <div className="pick-actions">
          <button className="btn primary" disabled={!!error} onClick={confirm}>
            {label}
          </button>
          {forSale && (
            <button className="btn secondary" onClick={() => auction(sel)}>
              Auction it
            </button>
          )}
        </div>
        <button className="btn ghost small" onClick={() => (pick.first === undefined ? setSelected(null) : setPick({ ...pick, first: undefined }))}>
          {pick.first === undefined ? 'Pick a different one' : 'Start the swap again'}
        </button>
      </>
    );
  } else {
    body = (
      <>
        {card && <p className="pick-instr">{card.instruction}</p>}
        {card && live.length > 1 && (
          <div className="pick-who" role="group" aria-label="Who drew it?">
            {live.map((p) => (
              <button
                key={p.id}
                style={{ ['--pc' as string]: p.color }}
                aria-pressed={p.id === pick.actor}
                aria-label={p.name}
                title={`${p.name} drew it`}
                onClick={() => setPick({ ...pick, actor: p.id, first: undefined })}
              >
                <TokenSprite token={p.token} />
              </button>
            ))}
          </div>
        )}
        {open.size ? (
          <>
            <p className={`pick-ask ${refusal ? 'no' : ''}`} key={refusal?.n ?? 0} role="status">
              {refusal?.text ?? prompt(pick)}
            </p>
            <p className="pick-count">
              {choices} to choose from
            </p>
          </>
        ) : (
          <p className="pick-ask">{actor.name} has nothing to pick, so nothing happens. Put the card back.</p>
        )}
        <button className="btn ghost small" onClick={() => setPick(null)}>
          {open.size ? 'Cancel' : 'Done'}
        </button>
      </>
    );
  }

  return {
    board,
    tap,
    panel: (
      <div className="pick-panel">
        <h2>
          <span className="event-icon small">{card ? EFFECT_ICON[card.effect] : '⌖'}</span>
          {card ? card.title : 'Location'}
        </h2>
        {body}
      </div>
    ),
  };
}
