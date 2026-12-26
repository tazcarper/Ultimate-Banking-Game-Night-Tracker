import { useState, type ReactNode } from 'react';
import { BOARD, COLOR_HEX, DEED_BY_ID, type Space } from '../data/game';
import { rentFor, type GameState } from '../engine/engine';
import { useBoardFx } from './BoardFx';
import { HouseIcon } from './common';
import type { BoardPicking } from './Picking';
import { TokenSprite, restFacing } from './TokenSprite';

/** Grid position of each of the 36 spaces on a 10×10 ring (GO bottom-right, clockwise). */
function pos(i: number): { row: number; col: number } {
  if (i <= 9) return { row: 10, col: 10 - i };
  if (i <= 18) return { row: 10 - (i - 9), col: 1 };
  if (i <= 27) return { row: 1, col: 1 + (i - 18) };
  return { row: 1 + (i - 27), col: 10 };
}

const SPECIAL: Record<Exclude<Space['kind'], 'property'>, { icon: string; label: string }> = {
  go: { icon: '➜', label: 'GO' },
  jail: { icon: '▦', label: 'Jail' },
  freeParking: { icon: 'P', label: 'Free Parking' },
  goToJail: { icon: '⛓', label: 'Go to Jail' },
  event: { icon: '★', label: 'Event' },
  location: { icon: '⌖', label: 'Location' },
};

function Tokens({ state, index, hidden }: { state: GameState; index: number; hidden: Set<number> }) {
  const here = state.players.filter((p) => !p.bankrupt && p.position === index && !hidden.has(p.id));
  if (!here.length) return null;
  return (
    <span className="tokens">
      {here.map((p) => (
        <span key={p.id} data-player={p.id} className={`tok ${p.inJail ? 'jailed' : ''} ${state.turn === p.id && !state.over ? 'current' : ''}`} style={{ ['--pc' as string]: p.color }} title={p.inJail ? `${p.name} (in Jail)` : p.name}>
          <TokenSprite token={p.token} facing={restFacing(index)} />
        </span>
      ))}
    </span>
  );
}

export function Board({
  state,
  onSpace,
  picking,
  flash,
  stamp,
  children,
  bare,
}: {
  state: GameState;
  /** Action count: animations run only when it goes up. */
  stamp: number;
  onSpace: (index: number) => void;
  /** Set while a property is being picked: which tiles qualify, and what the one in focus would change. */
  picking?: BoardPicking;
  flash?: Set<number>;
  children?: ReactNode;
  /** Cells only: no tokens and no animation layer (the Animation Lab draws its own). */
  bare?: boolean;
}) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const fx = useBoardFx(state, stamp, el);
  return (
    <div className={`board ${picking ? 'picking' : ''} ${picking?.focused ? 'focused' : ''} ${fx.three ? 'three' : ''}`} ref={setEl} data-bare={bare ? '' : undefined}>
      {BOARD.map((space, i) => {
        const { row, col } = pos(i);
        const corner = i % 9 === 0;
        const style = { gridRow: row, gridColumn: col };
        if (space.kind !== 'property') {
          const s = space.kind === 'jail' ? { icon: '▦', label: 'Jail / Visiting' } : SPECIAL[space.kind];
          return (
            <button
              key={i}
              data-space={i}
              className={`cell special ${space.kind} ${corner ? 'corner' : ''}`}
              style={style}
              onClick={() => onSpace(i)}
              aria-label={s.label}
            >
              <span className="cell-icon">{s.icon}</span>
              <span className="cell-label">{s.label}</span>
              {!bare && <Tokens state={state} index={i} hidden={fx.moving} />}
            </button>
          );
        }
        const deed = DEED_BY_ID[space.deed];
        const prop = state.props[deed.id];
        const owner = prop.owner !== null ? state.players[prop.owner] : null;
        return (
          <button
            key={i}
            data-space={i}
            className={`cell prop side-${Math.floor(i / 9)} ${picking?.mark(deed.id) ?? ''} ${owner ? 'owned' : ''} ${flash?.has(deed.id) ? 'flash' : ''}`}
            style={{ ...style, ['--band' as string]: COLOR_HEX[deed.color], ['--owner' as string]: owner?.color ?? 'transparent', ['--i' as string]: i }}
            onPointerEnter={(e) => e.pointerType === 'mouse' && picking?.onHover(deed.id)}
            onPointerLeave={() => picking?.onHover(null)}
            onClick={() => onSpace(i)}
            aria-label={`${deed.name}${owner ? `, owned by ${owner.name}, ${prop.level} ${prop.level === 1 ? 'house' : 'houses'}, rent ${rentFor(state, deed.id)}` : `, unowned, ${deed.price}`}`}
          >
            <span className="band" />
            <span className="cell-num">{deed.id}</span>
            <span className="cell-name">{deed.short}</span>
            {owner ? (
              <span className="cell-rent" title={`Rent M${rentFor(state, deed.id)}`}>
                M{rentFor(state, deed.id)}
              </span>
            ) : (
              <span className="cell-price">M{deed.price}</span>
            )}
            {!bare && <Tokens state={state} index={i} hidden={fx.moving} />}
          </button>
        );
      })}
      {BOARD.map((space, i) => {
        if (space.kind !== 'property') return null;
        const prop = state.props[space.deed];
        const owner = prop.owner !== null ? state.players[prop.owner] : null;
        const change = picking?.badge(space.deed);
        if (!owner && !change) return null;
        const { row, col } = pos(i);
        // House count sits just inside the ring of tiles, on the board's inner area.
        return (
          <div key={`h${i}`} className={`house-slot side-${Math.floor(i / 9)} ${picking?.mark(space.deed) ?? ''}`} style={{ gridRow: row, gridColumn: col, ['--owner' as string]: owner?.color ?? 'transparent', ['--i' as string]: i }} aria-hidden>
            {change ?? (
              <span className="cell-houses" data-houses={i}>
                <HouseIcon />
                {prop.level}
              </span>
            )}
          </div>
        );
      })}
      <div className="board-center" data-fx="bank">
        {children}
      </div>
      {!bare && fx.layer(el)}
    </div>
  );
}
