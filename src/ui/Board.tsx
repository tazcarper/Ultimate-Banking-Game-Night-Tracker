import { useState, type ReactNode } from 'react';
import { BOARD, COLOR_HEX, DEED_BY_ID, type ColorSet, type Space } from '../data/game';
import { rentFor, type GameState } from '../engine/engine';
import { useBoardFx } from './BoardFx';
import { HouseIcon } from './common';
import type { BoardPicking } from './Picking';
import { jailed } from './jailSpots';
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

/** Strip colors light enough to need dark digits. */
const LIGHT_BANDS = new Set<ColorSet>(['lightBlue', 'pink', 'orange', 'yellow']);

/**
 * Left and right tiles beside a corner share the space inside it with the tile round that corner
 * when both are properties, so their rent tag moves along the edge to leave room for the other.
 */
function tagShift(i: number): string {
  const corner = Math.round(i / 9) * 9;
  const across = BOARD[(2 * corner - i + BOARD.length) % BOARD.length];
  if (Math.floor(i / 9) % 2 === 0 || Math.abs(i - corner) !== 1 || across.kind !== 'property') return '';
  return pos(i).row === 9 ? 'shift-up' : 'shift-down';
}

function Tokens({ state, index, hidden }: { state: GameState; index: number; hidden: Set<number> }) {
  const here = state.players.filter((p) => !p.bankrupt && p.position === index && !hidden.has(p.id));
  if (!here.length) return null;
  return (
    <span className="tokens">
      {here.map((p) => (
        <span
          key={p.id}
          data-player={p.id}
          className={`tok ${p.inJail ? 'jailed' : ''} ${state.turn === p.id && !state.over ? 'current' : ''}`}
          style={{ ['--pc' as string]: p.color }}
          title={p.inJail ? `${p.name} (in Jail)` : p.name}
        >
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
  const fx = useBoardFx(state, stamp, el, !!picking);
  return (
    <div className="board-stage" onClick={(e) => e.target === e.currentTarget && fx.skip()}>
      {!bare && <div className="drive-sky" aria-hidden />}
      {!bare && <canvas className="board-land" aria-hidden />}
      {!bare && <div className="canvas-host life-host" aria-hidden />}
      <div
        className={`board ${picking ? 'picking' : ''} ${picking?.focused ? 'focused' : ''} ${fx.three ? 'three' : ''}`}
        ref={setEl}
        data-bare={bare ? '' : undefined}
      >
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
                className={`cell special ${space.kind} ${space.kind === 'jail' && state.players.some(jailed) ? 'occupied' : ''} ${corner ? 'corner' : `side-${Math.floor(i / 9)}`}`}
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
              <span className="cell-text">
                <span className="deed-row">
                  <span className="deed-no" style={{ color: LIGHT_BANDS.has(deed.color) ? '#10131c' : '#fff' }}>
                    {deed.id}
                  </span>
                  {!owner && (
                    <span className="cell-price">
                      <span className="unit">M</span>
                      {deed.price}
                    </span>
                  )}
                </span>
                <span className="cell-name">{deed.short}</span>
                {!bare && <Tokens state={state} index={i} hidden={fx.moving} />}
              </span>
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
          // House count and rent sit just inside the ring of tiles, on the board's inner area.
          return (
            <div
              key={`h${i}`}
              className={`house-slot side-${Math.floor(i / 9)} ${tagShift(i)} ${picking?.mark(space.deed) ?? ''}`}
              style={{ gridRow: row, gridColumn: col, ['--owner' as string]: owner?.color ?? 'transparent', ['--i' as string]: i }}
              aria-hidden
            >
              {change ?? (
                <span className="cell-houses rent-tag" data-houses={i}>
                  <span className="tag-houses">
                    <HouseIcon />
                    {fx.level(space.deed)}
                  </span>
                  <span className="tag-rent">
                    <span className="unit">M</span>
                    {DEED_BY_ID[space.deed].rents[fx.level(space.deed) - 1]}
                  </span>
                </span>
              )}
            </div>
          );
        })}
        <div className="board-center" data-fx="bank">
          {children}
        </div>
      </div>
      {!bare && fx.layer(el)}
    </div>
  );
}
