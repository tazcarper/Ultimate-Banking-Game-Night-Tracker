import { useLayoutEffect, useRef, useState } from 'react';
import type { GameState } from '../engine/engine';
import { netWorth, standings } from '../engine/engine';
import { RollingNumber, money } from './common';
import { play } from './sound';
import { paced } from './speed';
import { TokenSprite } from './TokenSprite';

type Order = 'turns' | 'leaders';
const ORDERS: [Order, string][] = [
  ['turns', 'Turn order'],
  ['leaders', 'Leaders'],
];

/** Slide the tiles to their new places when their order changes. */
function useSlide(ids: number[], order: Order) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef({ ids, order });
  const key = ids.join();
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { ids, order };
    if (!box.current || was.ids.join() === key) return;
    const tiles = [...box.current.children] as HTMLElement[];
    // When money changed the order, tiles wait for the coins to land where they were thrown.
    const delay = was.order === order ? paced(900) : 0;
    // Read every place before moving anything. A tile still on its way sets off from where it is.
    const from = tiles.map((tile, i) => {
      const slot = tiles[was.ids.indexOf(ids[i])] ?? tile;
      const now = new DOMMatrix(getComputedStyle(tile).transform);
      return { x: slot.offsetLeft - tile.offsetLeft + now.e, y: slot.offsetTop - tile.offsetTop + now.f };
    });
    tiles.forEach((tile, i) => {
      tile.getAnimations().forEach((a) => a.id === 'slide' && a.cancel());
      const { x, y } = from[i];
      if (!x && !y) return;
      tile.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
        id: 'slide',
        duration: paced(450),
        delay,
        easing: 'cubic-bezier(0.3, 0.9, 0.3, 1)',
        fill: 'backwards',
      });
    });
    // `ids` is a new list on every render; `key` says when it really changed.
  }, [key, order]);
  return box;
}

export function Players({ state, onPlayer }: { state: GameState; onPlayer: (id: number) => void }) {
  const [order, setOrder] = useState<Order>('turns');
  const ranks = standings(state).map((r) => r.player.id);
  const ids = order === 'leaders' ? ranks : state.players.map((p) => p.id);
  const box = useSlide(ids, order);
  return (
    <div className="scoreboard">
      <div className="score-order" role="group" aria-label="Sort the scoreboard">
        {ORDERS.map(([value, label]) => (
          <button
            key={value}
            aria-pressed={order === value}
            onClick={() => {
              play('tap');
              setOrder(value);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={`players n${state.players.length} by-${order}`} ref={box}>
        {ids.map((id) => {
          const p = state.players[id];
          const rank = ranks.indexOf(p.id) + 1;
          const turn = state.turn === p.id;
          return (
            <button
              key={p.id}
              className={`player ${turn ? 'turn' : ''} ${p.bankrupt ? 'bankrupt' : ''}`}
              style={{ ['--pc' as string]: p.color }}
              onClick={() => onPlayer(p.id)}
              data-fx={`player-${p.id}`}
            >
              <span className="player-top">
                <span className="player-token"><TokenSprite token={p.token} /></span>
                <span className="player-name">{p.name}</span>
                <span className={`rank r${rank}`}>{rank === 1 ? '👑' : `#${rank}`}</span>
              </span>
              <span className="player-cash">
                <RollingNumber value={p.cash} />
              </span>
              <span className="player-sub">
                <span className="worth">Worth {money(netWorth(state, p.id))}</span>
                {p.inJail && <span className="badge jail">In Jail</span>}
                {turn && !p.inJail && <span className="badge turn">Turn</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
