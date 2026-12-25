import { useMemo, useState } from 'react';
import { COLOR_HEX, DEED_BY_ID, DEEDS, EVENT_CARDS, type EventCard, type EventEffect } from '../data/game';
import { apply, GameError, ownedBy, type Action, type GameState } from '../engine/engine';
import { ActorPicker } from './PropertySheet';
import { HouseIcon, PlayerChip, Sheet } from './common';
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

type Need = 'own' | 'any' | 'other' | 'swap' | 'none' | 'move';
const NEED: Record<EventEffect, Need> = {
  ownToFive: 'own',
  ownSetUp: 'own',
  ownSetDown: 'own',
  ownSideUp: 'own',
  ownSideDown: 'own',
  ownUpNeighboursDown: 'own',
  anyResetToOne: 'any',
  moveAnywhere: 'move',
  bothCollect200: 'other',
  sendToJail: 'other',
  swap: 'swap',
  gridlock: 'none',
  onTheRun: 'none',
  highwayTax: 'none',
};

function DeedChips({ state, deeds, value, onPick }: { state: GameState; deeds: number[]; value?: number; onPick: (d: number) => void }) {
  if (!deeds.length) return <p className="muted">No properties to pick.</p>;
  return (
    <div className="deed-chips">
      {deeds.map((id) => {
        const d = DEED_BY_ID[id];
        const { level, owner } = state.props[id];
        return (
          <button key={id} className={`deed-chip ${value === id ? 'selected' : ''}`} style={{ ['--band' as string]: COLOR_HEX[d.color] }} onClick={() => onPick(id)}>
            <span className="deed-chip-num">{id}</span>
            {d.name}
            <span
              className="deed-chip-houses"
              style={{ ['--owner' as string]: owner !== null ? state.players[owner].color : undefined }}
              role="img"
              aria-label={`${level} ${level === 1 ? 'house' : 'houses'}`}
            >
              <HouseIcon />
              {level}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function EventSheet({
  state,
  at,
  defaultActor,
  dispatch,
  onMove,
  onClose,
}: {
  state: GameState;
  /** Board space of the Event space tapped, if any: marks the player there. */
  at?: number;
  defaultActor: number;
  dispatch: (a: Action) => boolean;
  /** Card moved the player: let them pick the property on the board. */
  onMove: (actor: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [card, setCard] = useState<EventCard | null>(null);
  const [actor, setActor] = useState(defaultActor);
  const [deed, setDeed] = useState<number>();
  const [other, setOther] = useState<number>();
  const [otherDeed, setOtherDeed] = useState<number>();

  const cards = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return EVENT_CARDS;
    return EVENT_CARDS.filter((c) => `${c.id} ${c.title} ${c.flavour} ${c.instruction}`.toLowerCase().includes(q));
  }, [query]);

  const action: Action | null = card ? { type: 'event', player: actor, card: card.id, deed, other, otherDeed, at } : null;

  // Preview the result by running the action against the current state.
  const preview = useMemo(() => {
    if (!action) return null;
    try {
      const next = apply(state, action);
      return { ok: true as const, log: next.log.slice(state.log.length) };
    } catch (e) {
      if (e instanceof GameError) return { ok: false as const, error: e.message };
      throw e;
    }
  }, [state, action]);

  if (!card) {
    return (
      <Sheet title="Which Event card?" onClose={onClose} wide>
        <input className="search" autoFocus placeholder="Search by title, number or effect: “rent”, “jail”, “swap”…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="event-grid">
          {cards.map((c) => (
            <button key={c.id} className={`event-card ${GOOD.includes(c.effect) ? 'good' : 'bad'}`} onClick={() => setCard(c)}>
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

  const need = NEED[card.effect];
  const mine = ownedBy(state, actor);
  const allOwned = DEEDS.filter((d) => state.props[d.id].owner !== null).map((d) => d.id);
  const confirm = () => {
    if (!action) return;
    if (dispatch(action)) {
      if (need === 'move') onMove(actor);
      else onClose();
    }
  };
  const changeActor = (id: number) => {
    setActor(id);
    setDeed(undefined);
    setOther(undefined);
    setOtherDeed(undefined);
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

      {(need === 'other' || need === 'swap') && (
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
                  onClick={() => {
                    setOther(p.id);
                    setOtherDeed(undefined);
                  }}
                />
              ))}
          </div>
        </div>
      )}
      {need === 'swap' && other !== undefined && (
        <div className="actor">
          <span className="actor-label">Their property</span>
          <DeedChips state={state} deeds={ownedBy(state, other)} value={otherDeed} onPick={setOtherDeed} />
        </div>
      )}
      {(need === 'own' || need === 'swap') && (
        <div className="actor">
          <span className="actor-label">{need === 'swap' ? 'Your property' : 'Pick one of your properties'}</span>
          <DeedChips state={state} deeds={mine} value={deed} onPick={setDeed} />
        </div>
      )}
      {need === 'any' && (
        <div className="actor">
          <span className="actor-label">Pick any owned property</span>
          <DeedChips state={state} deeds={allOwned} value={deed} onPick={setDeed} />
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
        {(need === 'own' && mine.length === 0) || (need === 'any' && allOwned.length === 0) ? (
          <>
            <p className="note">Nothing can happen, so nothing happens. Put the card back.</p>
            <button className="btn secondary big" onClick={onClose}>
              Done
            </button>
          </>
        ) : (
          <button className="btn primary big" disabled={!preview?.ok} onClick={confirm}>
            {need === 'move' ? 'Play card, then pick the property' : 'Play card'}
            {!preview?.ok && preview?.error && <small>{preview.error}</small>}
          </button>
        )}
        <button className="btn ghost" onClick={() => setCard(null)}>
          ← Different card
        </button>
      </div>
    </Sheet>
  );
}
