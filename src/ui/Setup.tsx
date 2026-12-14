import { useState } from 'react';
import type { PlayerSetup } from '../engine/engine';
import { PLAYER_COLORS, TOKENS } from './common';
import { play } from './sound';
import { START_CASH } from '../data/game';

export function Setup({ onStart }: { onStart: (p: PlayerSetup[]) => void }) {
  // Selected tokens in turn order.
  const [order, setOrder] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});

  const toggle = (id: string) => {
    play('tap');
    setOrder((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  };

  const start = () => {
    play('kaching');
    onStart(
      order.map((id, i) => {
        const t = TOKENS.find((x) => x.id === id)!;
        return { token: id, name: names[id]?.trim() || t.name, color: PLAYER_COLORS[TOKENS.indexOf(t)] ?? PLAYER_COLORS[i] };
      }),
    );
  };

  return (
    <div className="setup">
      <div className="setup-hero">
        <div className="logo-badge">M</div>
        <h1>Game Night Banker</h1>
        <p>A fan-made banker for the Ultimate Banking board game. Pick 2 to 4 tokens in the order you'll play.</p>
      </div>
      <div className="token-grid">
        {TOKENS.map((t, i) => {
          const pos = order.indexOf(t.id);
          const on = pos >= 0;
          return (
            <div key={t.id} className={`token-card ${on ? 'on' : ''}`} style={{ ['--pc' as string]: PLAYER_COLORS[i] }}>
              <button className="token-pick" onClick={() => toggle(t.id)} aria-pressed={on}>
                <span className="token-icon">{t.icon}</span>
                <span className="token-name">{t.name}</span>
                {on && <span className="token-order">{pos + 1}</span>}
              </button>
              {on && (
                <input
                  className="token-input"
                  placeholder="Player name (optional)"
                  value={names[t.id] ?? ''}
                  onChange={(e) => setNames({ ...names, [t.id]: e.target.value })}
                  maxLength={14}
                />
              )}
            </div>
          );
        })}
      </div>
      <button className="btn primary big" disabled={order.length < 2} onClick={start}>
        {order.length < 2 ? 'Pick at least 2 tokens' : `Start game · M${START_CASH.toLocaleString()} each`}
      </button>
    </div>
  );
}
