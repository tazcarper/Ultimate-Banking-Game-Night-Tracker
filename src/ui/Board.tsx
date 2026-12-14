import type { ReactNode } from 'react';
import { BOARD, COLOR_HEX, DEED_BY_ID, type Space } from '../data/game';
import type { GameState } from '../engine/engine';
import { tokenIcon } from './common';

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

function Tokens({ state, index }: { state: GameState; index: number }) {
  const here = state.players.filter((p) => !p.bankrupt && p.position === index);
  if (!here.length) return null;
  return (
    <span className="tokens">
      {here.map((p) => (
        <span key={p.id} className={`tok ${p.inJail ? 'jailed' : ''}`} style={{ ['--pc' as string]: p.color }} title={p.inJail ? `${p.name} (in Jail)` : p.name}>
          {tokenIcon(p.token)}
        </span>
      ))}
    </span>
  );
}

export function Board({
  state,
  onSpace,
  highlight,
  pickMode,
  flash,
  children,
}: {
  state: GameState;
  onSpace: (index: number) => void;
  highlight?: Set<number>;
  pickMode?: boolean;
  flash?: Set<number>;
  children?: ReactNode;
}) {
  return (
    <div className={`board ${pickMode ? 'picking' : ''}`}>
      {BOARD.map((space, i) => {
        const { row, col } = pos(i);
        const corner = i % 9 === 0;
        const style = { gridRow: row, gridColumn: col };
        if (space.kind !== 'property') {
          const s = space.kind === 'jail' ? { icon: '▦', label: 'Jail / Visiting' } : SPECIAL[space.kind];
          return (
            <button
              key={i}
              className={`cell special ${space.kind} ${corner ? 'corner' : ''}`}
              style={style}
              onClick={() => onSpace(i)}
              disabled={pickMode}
              aria-label={s.label}
            >
              <span className="cell-icon">{s.icon}</span>
              <span className="cell-label">{s.label}</span>
              <Tokens state={state} index={i} />
            </button>
          );
        }
        const deed = DEED_BY_ID[space.deed];
        const prop = state.props[deed.id];
        const owner = prop.owner !== null ? state.players[prop.owner] : null;
        return (
          <button
            key={i}
            className={`cell prop ${owner ? 'owned' : ''} ${highlight?.has(deed.id) ? 'hl' : ''} ${flash?.has(deed.id) ? 'flash' : ''}`}
            style={{ ...style, ['--band' as string]: COLOR_HEX[deed.color], ['--owner' as string]: owner?.color ?? 'transparent' }}
            onClick={() => onSpace(i)}
            aria-label={`${deed.name}${owner ? `, owned by ${owner.name}, rent level ${prop.level}` : `, unowned, ${deed.price}`}`}
          >
            <span className="band" />
            <span className="cell-num">{deed.id}</span>
            <span className="cell-name">{deed.short}</span>
            {owner ? (
              <span className="cell-owner">
                <span className="owner-token">{tokenIcon(owner.token)}</span>
                <span className="pips" aria-hidden>
                  {[1, 2, 3, 4, 5].map((l) => (
                    <i key={l} className={l <= prop.level ? 'on' : ''} />
                  ))}
                </span>
              </span>
            ) : (
              <span className="cell-price">M{deed.price}</span>
            )}
            <Tokens state={state} index={i} />
          </button>
        );
      })}
      <div className="board-center" data-fx="bank">
        {children}
      </div>
    </div>
  );
}
