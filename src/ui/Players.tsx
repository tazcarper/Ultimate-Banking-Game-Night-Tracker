import type { GameState } from '../engine/engine';
import { netWorth, standings } from '../engine/engine';
import { RollingNumber, money } from './common';
import { TokenSprite } from './TokenSprite';

export function Players({ state, onPlayer }: { state: GameState; onPlayer: (id: number) => void }) {
  const ranks = standings(state).map((r) => r.player.id);
  return (
    <div className={`players n${state.players.length}`}>
      {state.players.map((p) => {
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
  );
}
