import { useMemo, useState } from 'react';
import { EVENT_CARDS, type EventCard, type EventEffect } from '../data/game';
import { apply, GameError, jailBlock, type Action, type GameState } from '../engine/engine';
import { ActorPicker, LeaveJailFirst } from './PropertySheet';
import { PlayerChip, Sheet } from './common';
import { picksProperty } from './pickRules';
import { TokenSprite } from './TokenSprite';

export const EFFECT_ICON: Record<EventEffect, string> = {
  ownToFive: '⑤',
  ownSetUp: '▲▲',
  ownSetDown: '▼▼',
  ownSideUp: '⟰',
  ownSideDown: '⟱',
  ownUpNeighboursDown: '▼▲▼',
  anyResetToOne: '①',
  moveAnywhere: '⌖',
  bothCollect200: '+200',
  swap: '⇄',
  sendToJail: '▦',
  gridlock: 'P',
  onTheRun: '½',
  highwayTax: '−50',
};

const GOOD: EventEffect[] = ['ownToFive', 'ownSetUp', 'ownSideUp', 'ownUpNeighboursDown', 'moveAnywhere', 'bothCollect200', 'swap'];

export function EventSheet({
  state,
  at,
  defaultActor,
  dispatch,
  onPick,
  onClose,
}: {
  state: GameState;
  /** Board space of the Event space tapped, if any: marks the player there. */
  at?: number;
  defaultActor: number;
  dispatch: (a: Action) => boolean;
  /** The card is played on a property: pick it on the board. */
  onPick: (card: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [card, setCard] = useState<EventCard | null>(null);
  const [actor, setActor] = useState(defaultActor);
  const [other, setOther] = useState<number>();

  const cards = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return EVENT_CARDS;
    return EVENT_CARDS.filter((c) => `${c.id} ${c.title} ${c.flavour} ${c.instruction}`.toLowerCase().includes(q));
  }, [query]);

  const action: Action | null = card ? { type: 'event', player: actor, card: card.id, other, at } : null;

  // Preview the result by running the action against the current state.
  const preview = useMemo(() => {
    if (!action) return null;
    const jailed = jailBlock(state, action);
    if (jailed) return { ok: false as const, error: jailed };
    try {
      const next = apply(state, action);
      return { ok: true as const, log: next.log.slice(state.log.length) };
    } catch (e) {
      if (e instanceof GameError) return { ok: false as const, error: e.message };
      throw e;
    }
  }, [state, action]);

  if (!card && state.players[defaultActor].inJail) {
    return (
      <Sheet title="Event card" onClose={onClose}>
        <div className="actions">
          <LeaveJailFirst state={state} player={defaultActor} dispatch={dispatch} />
        </div>
      </Sheet>
    );
  }
  if (!card) {
    return (
      <Sheet title="Which Event card?" onClose={onClose} wide>
        <input className="search" autoFocus placeholder="Search by title, number or effect: “rent”, “jail”, “swap”…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="event-grid">
          {cards.map((c) => (
            <button key={c.id} className={`event-card ${GOOD.includes(c.effect) ? 'good' : 'bad'}`} onClick={() => (picksProperty(c.effect) ? onPick(c.id) : setCard(c))}>
              <span className="event-icon">{EFFECT_ICON[c.effect]}</span>
              <span className="event-title">{c.title}</span>
              <span className="event-instr">{c.instruction}</span>
            </button>
          ))}
          {!cards.length && <p className="muted">No card matches “{query}”.</p>}
        </div>
      </Sheet>
    );
  }

  const needsPlayer = card.effect === 'bothCollect200' || card.effect === 'sendToJail';
  const changeActor = (id: number) => {
    setActor(id);
    setOther(undefined);
  };

  return (
    <Sheet
      title={
        <span className="deed-title">
          <span className="event-icon small">{EFFECT_ICON[card.effect]}</span>
          {card.title}
        </span>
      }
      onClose={onClose}
    >
      <div className={`event-flip ${GOOD.includes(card.effect) ? 'good' : 'bad'}`}>
        <em>{card.flavour}</em>
        <strong>{card.instruction}</strong>
      </div>
      <ActorPicker state={state} value={actor} onChange={changeActor} label="Who drew it?" />

      {needsPlayer && (
        <div className="actor">
          <span className="actor-label">{card.effect === 'sendToJail' ? 'Send who to Jail?' : 'Pick another player'}</span>
          <div className="chips">
            {state.players
              .filter((p) => !p.bankrupt && p.id !== actor)
              .map((p) => (
                <PlayerChip
                  key={p.id}
                  icon={<TokenSprite token={p.token} />}
                  name={p.name}
                  color={p.color}
                  selected={other === p.id}
                  sub={p.inJail ? 'In Jail' : undefined}
                  onClick={() => setOther(p.id)}
                />
              ))}
          </div>
        </div>
      )}

      {preview?.ok && (
        <div className="preview">
          {preview.log.map((l, i) => (
            <p key={i}>
              {l.text}
              {l.boardHint && <span className="hint">{l.boardHint}</span>}
            </p>
          ))}
        </div>
      )}

      <div className="actions">
        {state.players[actor].inJail && <LeaveJailFirst state={state} player={actor} dispatch={dispatch} />}
        <button className="btn primary big" disabled={!preview?.ok} onClick={() => action && dispatch(action) && onClose()}>
          Play card
          {!preview?.ok && preview?.error && <small>{preview.error}</small>}
        </button>
        <button className="btn ghost" onClick={() => setCard(null)}>
          ← Different card
        </button>
      </div>
    </Sheet>
  );
}
